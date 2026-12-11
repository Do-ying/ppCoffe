import { createWorkBuddyCloud } from '@tencent-ai/workbuddy-cloud-sdk'
import Taro from '@tarojs/taro'

import type {
  Bean,
  BrewImage,
  BrewMethod,
  BrewRecord,
  Equipment,
  FlavorDefect,
  RestEvent,
  RestEventType,
  RoastBatch,
  RoastCurvePoint
} from '../../domain/types'
import type { FlavorCategory } from '../../domain/flavor'
import { BREW_METHODS, METHOD_MAP } from '../../domain/methods'
import { FLAVOR_CATEGORIES, FLAVOR_DEFECTS, validateFlavorCategories, upgradeFlavorColors } from '../../domain/flavor'
import { generatePlanCurve } from '../../domain/curve/generate'
import { computeRoastMetrics, developmentSeconds } from '../../domain/curve/roast'
import { paginateBrews } from '../../domain/brewPagination'
import { restStageInfo, validPeakWindow } from '../../domain/rest'
import { purchasedGramsUsed, purchasedStock } from '../../domain/stock'
import { diagnose } from '../../domain/diagnosis'
import { ApiRequestError, type RequestOptions, type Transport } from '../http'
import { CLOUD_CONFIG } from './config'
import { recipeRequest } from '../recipeData'

/**
 * 云服务传输层
 *
 * 页面只认 `services/index.ts` 里的语义化 API，这一层负责把同一批端点
 * 落到云数据库上（表结构见 docs 与 cloud-service database/management 约定）：
 *
 *   pp_beans / pp_brews / pp_roasts / pp_equipment / pp_rest_events / pp_uploads
 *
 * 写入口径：业务对象的可编辑字段整体存进 `payload`(jsonb)，另外把需要
 * 过滤/排序的字段（bean_id、method、brew_date…）冗余成真实列，便于查询。
 * 派生字段（养豆阶段、每克成本、剩余克数）不落库，读取时按 domain 函数重算
 * —— 与 mock 传输层、Flask 后端的 `_bean_payload` 保持同一套口径。
 *
 * 说明：当前应用是单人工具，未接入登录，数据表按「共享工作区」开放读写
 * （RLS 策略 `USING (true)`）。接入登录后应改为 `owner_id = auth.uid()` 口径。
 */

if (!CLOUD_CONFIG.endpoint || !CLOUD_CONFIG.publishableKey) {
  throw new Error('使用 cloud 模式前，请配置 TARO_APP_CLOUD_ENDPOINT 和 TARO_APP_CLOUD_PUBLISHABLE_KEY')
}

const cloud = createWorkBuddyCloud({
  endpoint: CLOUD_CONFIG.endpoint,
  oauthRelayBaseUrl: CLOUD_CONFIG.oauthRelayBaseUrl,
  publishableKey: CLOUD_CONFIG.publishableKey
})

/** 表名、行结构都是动态的，SDK 的强类型在这里帮不上忙，统一按 any 处理 */
const db = cloud.database as any

const TABLE = {
  beans: 'pp_beans',
  brews: 'pp_brews',
  roasts: 'pp_roasts',
  equipment: 'pp_equipment',
  restEvents: 'pp_rest_events',
  uploads: 'pp_uploads'
} as const

type Row = Record<string, any>
type QueryBuilder = any

const iso = () => new Date().toISOString()
const rid = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/* ------------------------------ 基础读写封装 ------------------------------ */

function toApiError(error: unknown): never {
  const raw = error as { code?: unknown; message?: unknown } | null
  const code = raw?.code ? String(raw.code) : 'CLOUD_ERROR'
  const message = raw?.message ? String(raw.message) : '云端请求失败'
  throw new ApiRequestError({ code, message })
}

async function run<T>(builder: QueryBuilder): Promise<T> {
  const res = (await builder) as { data: T; error: unknown }
  if (res?.error) toApiError(res.error)
  return res?.data
}

async function selectAll(table: string, order?: string): Promise<Row[]> {
  const builder = db.from(table).select('*')
  const rows = await run<Row[]>(order ? builder.order(order, { ascending: true }) : builder)
  return rows ?? []
}

async function insertRow(table: string, row: Row): Promise<Row> {
  const rows = (await run<Row[]>(db.from(table).insert(row).select())) ?? []
  if (!rows.length) {
    throw new ApiRequestError({ code: 'WRITE_DENIED', message: '云端拒绝写入，请稍后重试' })
  }
  return rows[0]
}

async function updateRow(table: string, id: string, patch: Row): Promise<Row> {
  const rows =
    (await run<Row[]>(db.from(table).update(patch).eq('id', id).select())) ?? []
  if (!rows.length) {
    throw new ApiRequestError({ code: 'NOT_FOUND', message: '记录不存在或无权修改' })
  }
  return rows[0]
}

async function deleteRows(table: string, filters: Row): Promise<number> {
  let builder = db.from(table).delete()
  Object.entries(filters).forEach(([column, value]) => {
    builder = builder.eq(column, value)
  })
  const rows = (await run<Row[]>(builder.select())) ?? []
  return rows.length
}

/* -------------------------------- 行 ↔ 领域对象 -------------------------------- */

function rowToBean(row: Row): Bean {
  const payload = (row.payload ?? {}) as Bean
  return {
    ...payload,
    id: row.id,
    createdAt: payload.createdAt ?? row.created_at,
    updatedAt: payload.updatedAt ?? row.updated_at
  }
}

function rowToBrew(row: Row): BrewRecord {
  const payload = (row.payload ?? {}) as BrewRecord
  return {
    ...payload,
    id: row.id,
    beanId: payload.beanId ?? row.bean_id,
    method: payload.method ?? row.method,
    brewDate: payload.brewDate ?? row.brew_date,
    createdAt: payload.createdAt ?? row.created_at,
    updatedAt: payload.updatedAt ?? row.updated_at
  }
}

function rowToRoast(row: Row): RoastBatch {
  const payload = (row.payload ?? {}) as RoastBatch
  return {
    ...payload,
    id: row.id,
    beanId: payload.beanId ?? row.bean_id,
    batchNo: payload.batchNo ?? row.batch_no,
    roastDate: payload.roastDate ?? row.roast_date,
    completed: payload.completed ?? row.completed ?? false,
    createdAt: undefined,
    updatedAt: undefined
  } as RoastBatch
}

function rowToEquipment(row: Row): Equipment {
  const payload = (row.payload ?? {}) as Equipment
  return { ...payload, id: row.id, createdAt: payload.createdAt ?? row.created_at }
}

function rowToRestEvent(row: Row): RestEvent {
  const payload = (row.payload ?? {}) as RestEvent
  return {
    ...payload,
    id: row.id,
    beanId: payload.beanId ?? row.bean_id,
    type: (payload.type ?? row.type) as RestEventType,
    occurredAt: payload.occurredAt ?? row.occurred_at,
    note: payload.note ?? row.note ?? undefined,
    createdAt: payload.createdAt ?? row.created_at,
    updatedAt: payload.updatedAt ?? row.updated_at
  }
}

/* -------------------------------- 派生字段 -------------------------------- */

/** 派生字段不落库：写之前剔除，读的时候重算，避免同一支豆在两处显示不一致 */
const BEAN_DERIVED = ['restStage', 'costPerGram', 'usedGreenGrams', 'stockPending']

function sanitizeBean(input: Partial<Bean>): Partial<Bean> {
  const clone: Record<string, unknown> = { ...input }
  BEAN_DERIVED.forEach(key => delete clone[key])
  // 生豆的剩余克数由炉次汇总算出，不存录入值
  if (clone.kind === 'green') delete clone.remainingGrams
  return clone as Partial<Bean>
}

/** 与 mock / 后端 `_bean_payload` 同口径：库存汇总 + 每克成本 + 养豆阶段 */
function enrichBean(bean: Bean, roasts: RoastBatch[], coverUrls: Map<string, string>): Bean {
  const beanRoasts = roasts.filter(r => r.beanId === bean.id)
  const used = Number(beanRoasts
    .filter(r => r.completed !== false && (r.greenGrams || 0) > 0)
    .reduce((sum, r) => sum + (r.greenGrams || 0), 0).toFixed(2))
  const purchased = bean.weightGrams || 0
  const isGreen = bean.kind === 'green'
  const pending =
    isGreen && (used > purchased || beanRoasts.some(r => !(0 < r.outGrams && r.outGrams <= r.greenGrams)))

  const costPerGram =
    bean.purchaseCostCents != null && purchased > 0
      ? Math.round((bean.purchaseCostCents / 100 / purchased) * 10000) / 10000
      : undefined

  const roastDate = isGreen
    ? (beanRoasts
        .filter(r => r.completed !== false)
        .sort((a, b) => (b.roastDate > a.roastDate ? 1 : -1))[0]?.roastDate ?? null)
    : bean.roastDate

  const coverUrl = bean.sourceFileKey ? coverUrls.get(bean.sourceFileKey) : undefined

  return {
    ...bean,
    roastLevel: isGreen ? null : bean.roastLevel,
    imageUrl: coverUrl ?? bean.imageUrl,
    usedGreenGrams: isGreen ? (pending ? undefined : used) : undefined,
    remainingGrams: isGreen
      ? pending
        ? undefined
        : Math.max(Number((purchased - used).toFixed(2)), 0)
      : bean.remainingGrams,
    stockPending: isGreen ? pending : false,
    costPerGram,
    restStage: restStageInfo(roastDate)
  }
}

async function purchasedBrews(beanIds: string[]): Promise<BrewRecord[]> {
  if (!beanIds.length) return []
  const brews: BrewRecord[] = []
  const pageSize = 100
  for (let offset = 0; ; offset += pageSize) {
    const rows = await run<Row[]>(db.from(TABLE.brews).select('id,bean_id,payload')
      .in('bean_id', beanIds).order('id').range(offset, offset + pageSize - 1)) ?? []
    brews.push(...rows.map(rowToBrew).filter(brew => brew.stockTracked))
    if (rows.length < pageSize) return brews
  }
}

function beanRow(bean: Bean): Row {
  return {
    id: bean.id,
    name: bean.name,
    roaster: bean.roaster ?? null,
    kind: bean.kind ?? null,
    process: bean.process ?? null,
    roast_level: bean.roastLevel ?? null,
    roast_date: bean.roastDate || null,
    weight_grams: bean.weightGrams ?? null,
    purchase_cost_cents: bean.purchaseCostCents ?? null,
    source_file_key: bean.sourceFileKey ?? null,
    payload: bean,
    updated_at: bean.updatedAt
  }
}

function brewRow(brew: BrewRecord): Row {
  return {
    id: brew.id,
    bean_id: brew.beanId,
    roast_batch_id: brew.roastBatchId ?? null,
    method: brew.method,
    brew_date: brew.brewDate,
    payload: brew,
    updated_at: brew.updatedAt
  }
}

function roastRow(roast: RoastBatch): Row {
  return {
    id: roast.id,
    bean_id: roast.beanId,
    batch_no: roast.batchNo ?? null,
    roast_date: roast.roastDate || null,
    completed: roast.completed ?? false,
    green_grams: roast.greenGrams ?? null,
    out_grams: roast.outGrams ?? null,
    payload: roast,
    updated_at: iso()
  }
}

function equipmentRow(item: Equipment): Row {
  return {
    id: item.id,
    type: item.type ?? null,
    name: item.name,
    payload: item
  }
}

function restEventRow(event: RestEvent): Row {
  return {
    id: event.id,
    bean_id: event.beanId,
    roast_batch_id: event.roastBatchId ?? null,
    type: event.type,
    occurred_at: event.occurredAt,
    note: event.note ?? null,
    payload: event,
    updated_at: event.updatedAt
  }
}

/* -------------------------------- 查询辅助 -------------------------------- */

async function fetchUploadUrls(keys: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(keys.filter(Boolean))]
  const map = new Map<string, string>()
  if (!unique.length) return map
  const rows =
    (await run<Row[]>(
      db.from(TABLE.uploads).select('object_key,url').in('object_key', unique)
    )) ?? []
  rows.forEach(row => map.set(String(row.object_key), String(row.url ?? '')))
  return map
}

/** 列表不下发图片本体：图床数据在 pp_uploads 里，详情页再按 objectKey 换 URL */
function slimBrew(brew: BrewRecord): BrewRecord {
  return { ...brew, images: undefined }
}

async function resolveBrewImages(brew: BrewRecord): Promise<BrewRecord> {
  const images = brew.images ?? []
  if (!images.length) return brew
  const urls = await fetchUploadUrls(images.map(image => image.objectKey))
  return {
    ...brew,
    images: images.map(image => ({
      ...image,
      url: urls.get(image.objectKey) ?? image.url ?? ''
    }))
  }
}

async function loadBeansWithRoasts(): Promise<{ beans: Bean[]; roasts: RoastBatch[] }> {
  const [beanRows, roastRows, uploadRows] = await Promise.all([
    selectAll(TABLE.beans, 'created_at'),
    selectAll(TABLE.roasts, 'created_at'),
    run<Row[]>(db.from(TABLE.uploads).select('object_key,url'))
  ])
  const coverUrls = new Map<string, string>()
  ;(uploadRows ?? []).forEach(row => coverUrls.set(String(row.object_key), String(row.url ?? '')))
  const roasts = (roastRows ?? []).map(rowToRoast)
  const beans = (beanRows ?? []).map(row => enrichBean(rowToBean(row), roasts, coverUrls))
  return { beans, roasts }
}

/* -------------------------------- 传输层实现 -------------------------------- */

export const cloudTransport: Transport = {
  async request<T>(options: RequestOptions): Promise<T> {
    const { method = 'GET', url, data, params } = options
    const body = (data ?? {}) as Record<string, any>
    const seg = url.split('/').filter(Boolean)
    const head = seg[0]

    if (head === 'recipes') {
      const key = 'ppcoffe.recipes'
      const saved = Taro.getStorageSync(key)
      const recipes = Array.isArray(saved) ? saved : []
      const result = recipeRequest<T>(options, recipes, () => rid('rc'))
      if (method !== 'GET') Taro.setStorageSync(key, recipes)
      return result
    }

    /* ---------------- 元数据：方式与词库都由前端 domain 提供，无需落库 ---------------- */
    if (url === '/methods') {
      return { items: BREW_METHODS } as T
    }
    if (url === '/flavor-wheel') {
      // 云服务模式的词库偏好保存在本机，与本机其余风味入口共用。
      const key = 'ppcoffe.cloud.flavorCategories'
      if (method === 'PATCH') {
        validateFlavorCategories(body.categories)
        Taro.setStorageSync(key, upgradeFlavorColors(body.categories))
      }
      const stored = Taro.getStorageSync(key)
      const categories = upgradeFlavorColors(stored || FLAVOR_CATEGORIES)
      if (JSON.stringify(stored) !== JSON.stringify(categories)) Taro.setStorageSync(key, categories)
      return {
        version: 'SCA-2016-WCR',
        categories: categories as FlavorCategory[],
        defects: FLAVOR_DEFECTS as FlavorDefect[]
      } as T
    }

    /* ---------------- 养豆事件：/beans/{beanId}/rest-events[/{eventId}] ---------------- */
    if (seg.includes('rest-events')) {
      const beanId = seg[1]
      const eventId = seg[3]
      const beanRows =
        (await run<Row[]>(db.from(TABLE.beans).select('id').eq('id', beanId))) ?? []
      if (!beanRows.length) {
        throw new ApiRequestError({ code: 'NOT_FOUND', message: '豆子不存在' })
      }

      if (method === 'GET') {
        const rows =
          (await run<Row[]>(
            cloud.database
              .from(TABLE.restEvents)
              .select('*')
              .eq('bean_id', beanId)
              .order('occurred_at', { ascending: false })
          )) ?? []
        return { items: rows.map(rowToRestEvent) } as T
      }

      if (method === 'POST') {
        const event: RestEvent = {
          id: rid('re'),
          beanId,
          roastBatchId: body.roastBatchId || undefined,
          type: body.type as RestEventType,
          occurredAt: body.occurredAt ?? iso(),
          note: body.note || undefined,
          createdAt: iso(),
          updatedAt: iso()
        }
        const row = await insertRow(TABLE.restEvents, {
          ...restEventRow(event),
          created_at: event.createdAt
        })
        return rowToRestEvent(row) as T
      }

      if (method === 'PATCH' && eventId) {
        const currentRows =
          (await run<Row[]>(
            db.from(TABLE.restEvents).select('*').eq('id', eventId).limit(1)
          )) ?? []
        if (!currentRows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '养豆事件不存在' })
        }
        const merged: RestEvent = {
          ...rowToRestEvent(currentRows[0]),
          ...(body as Partial<RestEvent>),
          updatedAt: iso()
        }
        const row = await updateRow(TABLE.restEvents, eventId, restEventRow(merged))
        return rowToRestEvent(row) as T
      }

      if (method === 'DELETE' && eventId) {
        const removed = await deleteRows(TABLE.restEvents, { id: eventId })
        if (!removed) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '养豆事件不存在' })
        }
        return { ok: true } as T
      }
    }

    /* ---------------- 豆子 ---------------- */
    if (head === 'beans') {
      // /beans/{id}/brews
      if (seg[2] === 'brews') {
        const rows =
          (await run<Row[]>(
            cloud.database
              .from(TABLE.brews)
              .select('*')
              .eq('bean_id', seg[1])
              .order('brew_date', { ascending: false })
          )) ?? []
        return { items: rows.map(rowToBrew).map(slimBrew) } as T
      }
      // /beans/{id}/roasts
      if (seg[2] === 'roasts') {
        const rows =
          (await run<Row[]>(db.from(TABLE.roasts).select('*').eq('bean_id', seg[1]))) ??
          []
        return { items: rows.map(rowToRoast) } as T
      }

      if (url === '/beans' && method === 'GET') {
        const { beans } = await loadBeansWithRoasts()
        const brews = await purchasedBrews(beans.filter(bean => bean.kind === 'purchased_roasted').map(bean => bean.id))
        return { items: beans.map(bean => bean.kind === 'purchased_roasted'
          ? { ...bean, remainingGrams: purchasedStock(bean, brews) } : bean) } as T
      }

      if (url === '/beans' && method === 'POST') {
        const payload = sanitizeBean(body as Partial<Bean>) as Bean
        const bean: Bean = {
          ...payload,
          id: rid('bn'),
          name: payload.name ?? '未命名豆子',
          roaster: payload.roaster ?? '',
          origin: payload.origin ?? { country: '' },
          process: payload.process ?? 'other',
          roastLevel: payload.roastLevel ?? null,
          roastDate: payload.roastDate ?? null,
          weightGrams: payload.weightGrams ?? 0,
          remainingGrams: payload.kind === 'purchased_roasted' ? payload.remainingGrams ?? payload.weightGrams : payload.remainingGrams,
          tags: payload.tags ?? [],
          createdAt: iso(),
          updatedAt: iso()
        }
        const row = await insertRow(TABLE.beans, { ...beanRow(bean), created_at: bean.createdAt })
        const { roasts } = await loadBeansWithRoasts()
        const coverUrls = await fetchUploadUrls(bean.sourceFileKey ? [bean.sourceFileKey] : [])
        return enrichBean(rowToBean(row), roasts, coverUrls) as T
      }

      if (seg[1] && method === 'GET') {
        const rows =
          (await run<Row[]>(db.from(TABLE.beans).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '豆子不存在' })
        }
        const bean = rowToBean(rows[0])
        const { roasts } = await loadBeansWithRoasts()
        const coverUrls = await fetchUploadUrls(bean.sourceFileKey ? [bean.sourceFileKey] : [])
        const result = enrichBean(bean, roasts, coverUrls)
        if (bean.kind === 'purchased_roasted') result.remainingGrams = purchasedStock(bean, await purchasedBrews([bean.id]))
        return result as T
      }

      if (seg[1] && method === 'PATCH') {
        const rows =
          (await run<Row[]>(db.from(TABLE.beans).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '豆子不存在' })
        }
        const merged = sanitizeBean({
          ...rowToBean(rows[0]),
          ...(body as Partial<Bean>),
          updatedAt: iso()
        }) as Bean
        const brews = merged.kind === 'purchased_roasted' ? await purchasedBrews([merged.id]) : []
        if (merged.kind === 'purchased_roasted' && body.remainingGrams != null) {
          merged.stockBaseGrams = body.remainingGrams + purchasedGramsUsed(merged.id, brews)
        }
        const row = await updateRow(TABLE.beans, seg[1], beanRow(merged))
        const { roasts } = await loadBeansWithRoasts()
        const coverUrls = await fetchUploadUrls(merged.sourceFileKey ? [merged.sourceFileKey] : [])
        const result = enrichBean(rowToBean(row), roasts, coverUrls)
        if (merged.kind === 'purchased_roasted') result.remainingGrams = purchasedStock(merged, brews)
        return result as T
      }

      if (seg[1] && method === 'DELETE') {
        const beanId = seg[1]
        // 与后端一致的级联：豆子下的冲煮、炉次、养豆事件一并清理
        await deleteRows(TABLE.brews, { bean_id: beanId })
        await deleteRows(TABLE.roasts, { bean_id: beanId })
        await deleteRows(TABLE.restEvents, { bean_id: beanId })
        const removed = await deleteRows(TABLE.beans, { id: beanId })
        if (!removed) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '豆子不存在' })
        }
        return { ok: true } as T
      }
    }

    /* ---------------- 冲煮 ---------------- */
    if (url === '/brews/derive-curve' && method === 'POST') {
      const methodMeta = BREW_METHODS.find(m => m.id === body.method)
      if (!methodMeta) {
        throw new ApiRequestError({ code: 'NOT_FOUND', message: '冲煮方式不存在' })
      }
      const steps = body.steps?.length ? body.steps : methodMeta.defaultSteps
      const curve = generatePlanCurve(steps, body.params?.brewSeconds ?? 180)
      return { points: curve.points, stages: curve.stages, meta: { generator: 'cloud-plan-v1' } } as T
    }

    if (head === 'brews') {
      if (url === '/brews' && method === 'GET') {
        let builder = db.from(TABLE.brews).select('*')
        if (params?.method) builder = builder.eq('method', String(params.method))
        if (params?.beanId) builder = builder.eq('bean_id', String(params.beanId))
        if (params?.from) builder = builder.gte('brew_date', String(params.from))
        if (params?.to) builder = builder.lte('brew_date', String(params.to))
        const rows = (await run<Row[]>(builder.order('brew_date', { ascending: false }))) ?? []
        return paginateBrews(rows.map(rowToBrew).map(slimBrew), params?.limit, params?.cursor) as T
      }

      if (url === '/brews' && method === 'POST') {
        const beanRows =
          (await run<Row[]>(db.from(TABLE.beans).select('*').eq('id', body.beanId))) ??
          []
        if (!beanRows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '豆子不存在' })
        }
        const bean = rowToBean(beanRows[0])
        if (!bean.kind) throw new Error('请先确认豆子类型')
        if (bean.kind === 'green') {
          const roastRows =
            (await run<Row[]>(
              db.from(TABLE.roasts).select('*').eq('id', body.roastBatchId ?? '')
            )) ?? []
          const roast = roastRows.length ? rowToRoast(roastRows[0]) : null
          if (!roast || roast.beanId !== bean.id || !roast.completed) {
            throw new Error('生豆冲煮需选择已完成的烘焙炉次')
          }
        }
        if (bean.kind === 'purchased_roasted' && body.roastBatchId) {
          throw new Error('成品豆冲煮无需关联炉次')
        }
        const methodMeta = BREW_METHODS.find(m => m.id === body.method)
        if (!methodMeta) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '冲煮方式不存在' })
        }
        const steps = body.steps?.length ? body.steps : methodMeta.defaultSteps
        const brew: BrewRecord = {
          ...(body as Partial<BrewRecord>),
          stockTracked: true,
          id: rid('br'),
          beanId: body.beanId,
          method: body.method,
          params: body.params,
          steps,
          curve:
            body.curve ??
            generatePlanCurve(steps, body.params?.brewSeconds ?? 180),
          flavor: body.flavor,
          notes: body.notes ?? '',
          brewDate: body.brewDate ?? iso(),
          createdAt: iso(),
          updatedAt: iso()
        }
        const row = await insertRow(TABLE.brews, { ...brewRow(brew), created_at: brew.createdAt })
        return resolveBrewImages(rowToBrew(row)) as Promise<T>
      }

      if (seg[1] && seg[2] === 'diagnosis' && method === 'GET') {
        const rows =
          (await run<Row[]>(db.from(TABLE.brews).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '冲煮记录不存在' })
        }
        const brew = rowToBrew(rows[0])
        return diagnose(METHOD_MAP[brew.method], brew.flavor) as T
      }

      if (seg[1] && method === 'GET') {
        const rows =
          (await run<Row[]>(db.from(TABLE.brews).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '冲煮记录不存在' })
        }
        return resolveBrewImages(rowToBrew(rows[0])) as Promise<T>
      }

      if (seg[1] && method === 'PATCH') {
        const rows =
          (await run<Row[]>(db.from(TABLE.brews).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '冲煮记录不存在' })
        }
        const brew = rowToBrew(rows[0])
        const merged: BrewRecord = {
          ...brew,
          ...(body as Partial<BrewRecord>),
          params: { ...brew.params, ...body.params },
          stockTracked: brew.stockTracked,
          updatedAt: iso()
        }
        const row = await updateRow(TABLE.brews, seg[1], brewRow(merged))
        return resolveBrewImages(rowToBrew(row)) as Promise<T>
      }

      if (seg[1] && method === 'DELETE') {
        const removed = await deleteRows(TABLE.brews, { id: seg[1] })
        if (!removed) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '冲煮记录不存在' })
        }
        return { ok: true } as T
      }
    }

    /* ---------------- 烘焙 ---------------- */
    if (head === 'roasts') {
      if (url === '/roasts' && method === 'GET') {
        const rows = await selectAll(TABLE.roasts, 'roast_date')
        return { items: rows.map(rowToRoast) } as T
      }

      if (url === '/roasts' && method === 'POST') {
        const beanRows =
          (await run<Row[]>(db.from(TABLE.beans).select('*').eq('id', body.beanId))) ??
          []
        if (!beanRows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '豆子不存在' })
        }
        const bean = rowToBean(beanRows[0])
        if (bean.kind !== 'green') throw new Error('只有生豆可以新增烘焙批次')

        const submissionId = body.submissionId as string | undefined
        const id = submissionId ? `rb_${submissionId}` : rid('rb')
        if (submissionId) {
          const exists = (await run<Row[]>(
            db.from(TABLE.roasts).select('*').eq('id', id)
          )) ?? []
          if (exists.length) return rowToRoast(exists[0]) as T
        }

        const { roasts, beans } = await loadBeansWithRoasts()
        const current = beans.find(item => item.id === bean.id) ?? enrichBean(bean, roasts, new Map())
        if (current.remainingGrams != null && (body.greenGrams ?? 0) > current.remainingGrams) {
          throw new Error('生豆用量超出购入克数')
        }

        const points = body.curve as RoastCurvePoint[] | undefined
        const events = body.events ?? []
        const completed =
          events.some((event: any) => event.type === 'drop' && event.atSecond > 0) &&
          (body.outGrams ?? 0) > 0 &&
          (body.outGrams ?? 0) <= (body.greenGrams ?? 0)

        const roast: RoastBatch = {
          id,
          beanId: bean.id,
          batchNo: body.batchNo,
          roaster: body.roaster ?? '',
          greenGrams: body.greenGrams ?? 0,
          outGrams: body.outGrams ?? 0,
          weightLossPercent: body.greenGrams
            ? Math.round(((body.greenGrams - (body.outGrams ?? 0)) / body.greenGrams) * 1000) / 10
            : 0,
          totalSeconds: body.totalSeconds ?? 0,
          developmentSeconds: body.developmentSeconds,
          events,
          dtrPercent: body.dtrPercent ?? 0,
          phaseRatio: body.phaseRatio ?? { drying: 0, maillard: 0, development: 0 },
          cuppingScore: body.cuppingScore,
          notes: body.notes,
          roastDate: body.roastDate ?? iso(),
          roastLevel: body.roastLevel,
          peakWindow: body.peakWindow,
          completed,
          curve: points
            ? {
                id: `cv_${id}`,
                ownerType: 'roast',
                ownerId: id,
                source: 'keypoint',
                xAxis: 'time',
                unit: 'second',
                points,
                events
              }
            : undefined
        }
        if (roast.peakWindow != null && (!roast.completed || !validPeakWindow(roast.peakWindow))) {
          throw new Error('赏味期须绑定已完成炉次，结束日不得早于开始日')
        }
        Object.assign(roast, computeRoastMetrics(roast), { developmentSeconds: developmentSeconds(roast.events ?? [], roast.developmentSeconds) })
        if (roast.developmentSeconds != null && (!Number.isInteger(roast.developmentSeconds) || roast.developmentSeconds < 0 || roast.developmentSeconds > roast.totalSeconds)) throw new Error('发展时长不能超过总时长')
        const row = await insertRow(TABLE.roasts, { ...roastRow(roast), created_at: iso() })
        return rowToRoast(row) as T
      }

      if (seg[1] && method === 'GET') {
        const rows =
          (await run<Row[]>(db.from(TABLE.roasts).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '烘焙批次不存在' })
        }
        return rowToRoast(rows[0]) as T
      }

      if (seg[1] && method === 'PATCH') {
        const rows =
          (await run<Row[]>(db.from(TABLE.roasts).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '烘焙批次不存在' })
        }
        const current = rowToRoast(rows[0])
        const merged: RoastBatch = { ...current, ...(body as Partial<RoastBatch>) }
        if (Array.isArray(body.curve)) merged.curve = { ...current.curve, source: 'keypoint', points: body.curve, events: merged.events }
        else if (merged.curve) merged.curve = { ...merged.curve, events: merged.events }
        merged.completed = !!merged.events?.some(event => event.type === 'drop' && event.atSecond > 0) && 0 < merged.outGrams && merged.outGrams <= merged.greenGrams
        if (merged.peakWindow != null && (!merged.completed || !validPeakWindow(merged.peakWindow))) {
          throw new Error('赏味期须绑定已完成炉次，结束日不得早于开始日')
        }
        merged.weightLossPercent = merged.greenGrams
          ? Math.round(((merged.greenGrams - merged.outGrams) / merged.greenGrams) * 1000) / 10
          : 0
        Object.assign(merged, computeRoastMetrics(merged), { developmentSeconds: developmentSeconds(merged.events ?? [], merged.developmentSeconds) })
        if (merged.developmentSeconds != null && (!Number.isInteger(merged.developmentSeconds) || merged.developmentSeconds < 0 || merged.developmentSeconds > merged.totalSeconds)) throw new Error('发展时长不能超过总时长')
        const row = await updateRow(TABLE.roasts, seg[1], roastRow(merged))
        return rowToRoast(row) as T
      }

      if (seg[1] && method === 'DELETE') {
        const id = seg[1]
        const [roastRows, brews, events] = await Promise.all([
          run<Row[]>(db.from(TABLE.roasts).select('id').eq('id', id)),
          run<Row[]>(db.from(TABLE.brews).select('id').eq('roast_batch_id', id)),
          run<Row[]>(db.from(TABLE.restEvents).select('id').eq('roast_batch_id', id))
        ])
        if (!roastRows?.length) throw new ApiRequestError({ code: 'NOT_FOUND', message: '烘焙批次不存在' })
        const cascade = options.params?.cascade === true || options.params?.cascade === 'true'
        if (!cascade && ((brews ?? []).length || (events ?? []).length)) {
          throw new Error('请先处理关联的冲煮和养豆记录')
        }
        if (cascade) {
          await deleteRows(TABLE.brews, { roast_batch_id: id })
          await deleteRows(TABLE.restEvents, { roast_batch_id: id })
        }
        const removed = await deleteRows(TABLE.roasts, { id })
        if (!removed) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '烘焙批次不存在' })
        }
        return { ok: true } as T
      }
    }

    /* ---------------- 器具 ---------------- */
    if (head === 'equipment') {
      if (url === '/equipment' && method === 'GET') {
        const rows = await selectAll(TABLE.equipment, 'created_at')
        return { items: rows.map(rowToEquipment) } as T
      }
      if (url === '/equipment' && method === 'POST') {
        const item: Equipment = {
          ...(body as Equipment),
          id: rid('eq'),
          createdAt: iso()
        }
        const row = await insertRow(TABLE.equipment, {
          ...equipmentRow(item),
          created_at: item.createdAt
        })
        return rowToEquipment(row) as T
      }
      if (seg[1] && method === 'PATCH') {
        const rows =
          (await run<Row[]>(db.from(TABLE.equipment).select('*').eq('id', seg[1]))) ?? []
        if (!rows.length) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '器具不存在' })
        }
        const merged: Equipment = { ...rowToEquipment(rows[0]), ...(body as Partial<Equipment>) }
        const row = await updateRow(TABLE.equipment, seg[1], equipmentRow(merged))
        return rowToEquipment(row) as T
      }
      if (seg[1] && method === 'DELETE') {
        const removed = await deleteRows(TABLE.equipment, { id: seg[1] })
        if (!removed) {
          throw new ApiRequestError({ code: 'NOT_FOUND', message: '器具不存在' })
        }
        return { ok: true } as T
      }
    }

    /* ---------------- 图片 ---------------- */
    if (url === '/uploads/presign' && method === 'POST') {
      // 云端未接登录，对象存储不可用：直接走内联上传（见 /uploads）
      const objectKey = String(body.filename || `brew/${Date.now()}.jpg`)
      return { objectKey, uploadUrl: '', publicUrl: '', headers: {} } as T
    }

    if (url === '/uploads' && method === 'POST') {
      const objectKey = String(body.filename || `img/${Date.now()}.jpg`)
      const image: BrewImage = {
        id: rid('img'),
        objectKey,
        url: String(body.dataUri ?? ''),
        sizeBytes: Number(body.sizeBytes ?? 0)
      }
      await insertRow(TABLE.uploads, {
        id: image.id,
        object_key: image.objectKey,
        url: image.url,
        size_bytes: image.sizeBytes,
        created_at: iso()
      })
      return image as T
    }

    if (url === '/uploads' && method === 'DELETE') {
      const objectKey = String(params?.objectKey ?? '')
      if (objectKey) await deleteRows(TABLE.uploads, { object_key: objectKey })
      return { ok: true } as T
    }

    /* ---------------- 统计 ---------------- */
    if (url === '/stats/summary' && method === 'GET') {
      const [{ beans, roasts }, brewRows] = await Promise.all([
        loadBeansWithRoasts(),
        selectAll(TABLE.brews, 'brew_date')
      ])
      const brews = (brewRows ?? []).map(rowToBrew)
      const today = iso().slice(0, 10)
      const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
      const weekBrews = brews.filter(b => b.brewDate >= weekAgo)
      const avg = weekBrews.length
        ? weekBrews.reduce((sum, b) => sum + (b.flavor?.overall ?? 0), 0) / weekBrews.length
        : 0
      const byMethod: Record<string, number> = {}
      weekBrews.forEach(b => {
        byMethod[b.method] = (byMethod[b.method] || 0) + 1
      })

      return {
        today: {
          brewCount: brews.filter(b => String(b.brewDate).slice(0, 10) === today).length,
          roastCount: roasts.filter(r => String(r.roastDate ?? '').slice(0, 10) === today).length,
          avgFlavor: Number(avg.toFixed(1))
        },
        week: { brewCount: weekBrews.length, avgFlavor: Number(avg.toFixed(1)), byMethod },
        restingBeans: beans.flatMap(bean => {
          const sources =
            bean.kind === 'green'
              ? roasts
                  .filter(roast => roast.beanId === bean.id && roast.completed)
                  .map(roast => ({
                    roastDate: roast.roastDate,
                    roastBatchId: roast.id,
                    batchNo: roast.batchNo
                  }))
              : [{ roastDate: bean.roastDate ?? undefined }]
          return sources.flatMap(source => {
            const info = restStageInfo(source.roastDate)
            if (info.days == null || !info.roastDate || info.stage === 'unknown') return []
            return [
              {
                ...source,
                beanId: bean.id,
                name: bean.name,
                roastDate: info.roastDate,
                daysSinceRoast: info.days,
                stage: info.stage as 'resting' | 'peak' | 'fading'
              }
            ]
          })
        }),
        activeSession: null
      } as T
    }

    throw new ApiRequestError({
      code: 'NOT_IMPLEMENTED',
      message: `云服务未实现该端点：${method} ${url}`
    })
  }
}

/** 供 services/index.ts 按需加载 */
export async function cloudRequest<T>(options: RequestOptions): Promise<T> {
  return cloudTransport.request<T>(options)
}

export type { BrewMethod }
