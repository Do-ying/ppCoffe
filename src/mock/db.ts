import type {
  Bean,
  BrewImage,
  BrewRecord,
  BrewCurve,
  Equipment,
  FlavorProfile,
  RestEvent,
  RoastBatch,
  RoastCurvePoint
} from '../domain/types'
import { BREW_METHODS, METHOD_MAP } from '../domain/methods'
import { FLAVOR_CATEGORIES, FLAVOR_DEFECTS, validateFlavorCategories, upgradeFlavorColors, type FlavorCategory } from '../domain/flavor'
import { diagnose } from '../domain/diagnosis'
import { generatePlanCurve } from '../domain/curve/generate'
import { recipeRequest } from '../services/recipeData'
import type { Recipe } from '../domain/types'
import { generateRoastCurve, computeRoastMetrics, developmentSeconds } from '../domain/curve/roast'
import { restStageInfo, validPeakWindow } from '../domain/rest'
import { purchasedGramsUsed, purchasedStock, roastedGramsUsed, roastedStock } from '../domain/stock'
import { paginateBrews } from '../domain/brewPagination'
import type { RequestOptions, Transport } from '../services/http'

/**
 * Mock 内存数据库与传输层
 *
 * 实现 docs/02-接口契约.md 中定义的全部端点语义（列表筛选、CRUD、派生曲线、对比、诊断），
 * 让前端在后端就绪前也能跑通完整业务闭环。
 */

const now = () => new Date().toISOString()

/* ---------------------------------- fixtures ---------------------------------- */

const beanFixtures: Bean[] = [
  {
    id: 'bn_eth_01',
    kind: 'green',
    name: '耶加雪菲 · 科契尔 水洗 G1',
    roaster: '几何咖啡',
    origin: { country: '埃塞俄比亚', region: 'Sidama', farm: 'Kochere', altitudeMasl: 1950, variety: '74158' },
    process: 'washed',
    roastLevel: 'light',
    agtron: 62,
    roastDate: null,
    weightGrams: 1000,
    remainingGrams: 500,
    purchaseCostCents: 12000,
    tags: ['花果香'],
    notes: '柑橘与白桃，尾段有红茶感',
    createdAt: '2026-11-10T10:00:00Z',
    updatedAt: '2026-11-10T10:00:00Z'
  },
  {
    id: 'bn_col_02',
    kind: 'purchased_roasted',
    name: '哥伦比亚 · 慧兰 慢速日晒',
    roaster: '乔治队长',
    origin: { country: '哥伦比亚', region: 'Huila', farm: 'El Diviso', altitudeMasl: 1800 },
    process: 'natural',
    roastLevel: 'medium',
    roastDate: '2026-11-16',
    weightGrams: 250,
    remainingGrams: 250,
    tags: ['莓果'],
    notes: '发酵感莓果，焦糖甜感明显',
    createdAt: '2026-11-16T08:00:00Z',
    updatedAt: '2026-11-16T08:00:00Z'
  },
  {
    id: 'bn_br_03',
    kind: 'purchased_roasted',
    name: '巴西 · 喜拉多 拼配',
    roaster: '自有烘焙',
    origin: { country: '巴西', region: 'Minas Gerais' },
    process: 'washed',
    roastLevel: 'medium_dark',
    roastDate: '2026-11-05',
    weightGrams: 500,
    remainingGrams: 80,
    tags: ['意式'],
    notes: '用于意式，坚果与可可为主',
    createdAt: '2026-11-05T06:00:00Z',
    updatedAt: '2026-11-05T06:00:00Z'
  }
]

function flavor(
  axes: FlavorProfile['axes'],
  descriptors: FlavorProfile['descriptors'] = [],
  note = ''
): FlavorProfile {
  return {
    axes,
    descriptors,
    defects: [],
    tempStage: 'warm',
    overall: Number(((axes.acidity + axes.sweetness + axes.body + axes.flavor + axes.aftertaste + axes.balance) / 6).toFixed(1)),
    note
  }
}

function buildBrew(
  id: string,
  beanId: string,
  methodId: string,
  dose: number,
  water: number,
  seconds: number,
  temp: number,
  axes: FlavorProfile['axes'],
  note: string,
  daysAgo: number
): BrewRecord {
  const method = BREW_METHODS.find(m => m.id === methodId)!
  const steps = method.defaultSteps
  const curve: BrewCurve = generatePlanCurve(steps, seconds)
  const date = new Date(Date.now() - daysAgo * 86400000)
  return {
    id,
    beanId,
    method: methodId,
    params: {
      doseGrams: dose,
      waterGrams: water,
      yieldGrams: Math.round(water * 0.9),
      brewSeconds: seconds,
      temperature: temp,
      preinfusionSeconds: method.params.preinfusionSeconds?.default,
      ratio: Number((water / dose).toFixed(2))
    },
    steps,
    curve,
    flavor: flavor(axes, [], note),
    notes: note,
    brewDate: date.toISOString(),
    createdAt: date.toISOString(),
    updatedAt: date.toISOString()
  }
}

const brewFixtures: BrewRecord[] = [
  buildBrew(
    'br_001',
    'bn_eth_01',
    'pour_over_v60',
    15,
    250,
    168,
    93,
    { acidity: 8, sweetness: 4, body: 4, flavor: 7, aftertaste: 4, balance: 5 },
    '前段有明显柑橘酸，尾段发苦，余韵偏短',
    2
  ),
  buildBrew(
    'br_002',
    'bn_eth_01',
    'pour_over_v60',
    15,
    260,
    155,
    94,
    { acidity: 6, sweetness: 7, body: 4, flavor: 8, aftertaste: 7, balance: 7 },
    '磨细一格后甜感上来了，柑橘与白桃',
    1
  ),
  buildBrew(
    'br_003',
    'bn_br_03',
    'espresso',
    18,
    40,
    29,
    93,
    { acidity: 4, sweetness: 6, body: 8, flavor: 6, aftertaste: 6, balance: 7 },
    '坚果与可可，crema 厚实',
    1
  ),
  buildBrew(
    'br_004',
    'bn_col_02',
    'french_press',
    15,
    250,
    240,
    91,
    { acidity: 3, sweetness: 7, body: 8, flavor: 5, aftertaste: 6, balance: 5 },
    '醇厚带油，莓果甜感好',
    3
  )
]

const roastFixtures: RoastBatch[] = [
  {
    id: 'rb_001',
    beanId: 'bn_eth_01',
    completed: true,
    roastLevel: 'light',
    batchNo: '2026-1110-A',
    roaster: 'Aillio Bullet R2',
    greenGrams: 500,
    outGrams: 425,
    weightLossPercent: 15,
    totalSeconds: 512,
    events: [
      { type: 'charge', atSecond: 0, temperature: 205 },
      { type: 'turningPoint', atSecond: 78, temperature: 108 },
      { type: 'dryEnd', atSecond: 240, temperature: 158 },
      { type: 'firstCrack', atSecond: 348, temperature: 201 },
      { type: 'drop', atSecond: 512, temperature: 216 }
    ],
    dtrPercent: 32,
    phaseRatio: { drying: 46.9, maillard: 21.1, development: 32 },
    cuppingScore: 86.5,
    notes: '梅纳期偏长，发展比略高，甜感好但酸质略钝',
    roastDate: '2026-11-10T09:00:00Z'
  }
]

/* ---------------------------------- 器具 ---------------------------------- */

const equipmentFixtures: Equipment[] = [
  {
    id: 'eq_grinder_ek43',
    type: 'grinder',
    name: 'EK43',
    brand: 'Fellow',
    model: 'EK43 S',
    notes: '#22 约 0.8mm，粗细以刻度计',
    createdAt: '2026-09-01T02:00:00Z'
  },
  {
    id: 'eq_grinder_rosso',
    type: 'grinder',
    name: 'Rosso 绞磨',
    brand: 'Home',
    model: 'Rosso R2',
    notes: '刻度 0-40，越大越细',
    createdAt: '2026-09-02T02:00:00Z'
  },
  {
    id: 'eq_dripper_v60',
    type: 'dripper',
    name: 'V60 02 滤杯',
    brand: 'Hario',
    model: '02 陶瓷',
    createdAt: '2026-09-03T02:00:00Z'
  },
  {
    id: 'eq_dripper_kalita',
    type: 'dripper',
    name: 'Kalita Wave 185',
    brand: 'Kalita',
    model: 'Wave 185 灰',
    createdAt: '2026-09-03T02:00:00Z'
  },
  {
    id: 'eq_brewer_kettle',
    type: 'brewer',
    name: '细口手冲壶',
    brand: 'Fellow',
    model: 'Stagg EKG',
    notes: '控温 92℃',
    createdAt: '2026-09-04T02:00:00Z'
  },
  {
    id: 'eq_scale',
    type: 'scale',
    name: '电子秤',
    brand: 'TIMEMORE',
    model: 'Black Series',
    notes: '0.1g 精度，蓝牙连接',
    createdAt: '2026-09-05T02:00:00Z'
  },
  {
    id: 'eq_espresso_machine',
    type: 'espresso',
    name: '半自动咖啡机',
    brand: 'ECM',
    model: 'Synchronika',
    notes: 'E61 冲煮头，58mm 粉碗',
    createdAt: '2026-09-06T02:00:00Z'
  },
  {
    id: 'eq_roaster',
    type: 'roaster',
    name: '烘豆机',
    brand: 'Aillio',
    model: 'Bullet R2',
    createdAt: '2026-09-07T02:00:00Z'
  }
]

/* ---------------------------------- mock db ---------------------------------- */

export interface CoffeeData {
  beans: Bean[]
  brews: BrewRecord[]
  roasts: RoastBatch[]
  equipment: Equipment[]
  uploads: BrewImage[]
  restEvents: RestEvent[]
  recipes?: Recipe[]
  flavorCategories?: FlavorCategory[]
}

/** 上传登记本身不算引用。封面和冲煮可以共用一张照片。 */
export function referencedPhotos(data: CoffeeData) {
  const keys = new Set<string>()
  function add(key?: string | null, url?: string | null) {
    if (key) keys.add(key)
    if (url?.startsWith('ppcoffe-file:')) keys.add(url.slice('ppcoffe-file:'.length))
  }
  data.beans.forEach(bean => add(bean.sourceFileKey, bean.imageUrl))
  data.equipment.forEach(item => add(item.imageKey, item.imageUrl))
  data.brews.forEach(brew => brew.images?.forEach(image => add(image.objectKey, image.url)))
  return keys
}

const fixtures: CoffeeData = {
  beans: [...beanFixtures],
  brews: [...brewFixtures],
  // 读取形态的 curve 是**对象** `{ points, events }` —— 与后端 RoastCurve.to_dict() 一致。
  // （提交时才是点数组，前端靠 RoastBatchPayload 区分这两种形态）
  roasts: roastFixtures.map(r => ({
    ...r,
    curve: {
      id: `cv_${r.id}`,
      ownerType: 'roast',
      ownerId: r.id,
      source: 'keypoint',
      xAxis: 'time',
      unit: 'second',
      points: generateRoastCurve(r.events, r.totalSeconds),
      events: r.events
    }
  })),
  equipment: [...equipmentFixtures],
  uploads: [],
  restEvents: []
}


function kindLocked(bean: Bean, db: CoffeeData) {
  return !!bean.kind && [db.roasts, db.brews, db.restEvents].some(rows => rows.some(row => row.beanId === bean.id))
}

function usedGreenGrams(roasts: RoastBatch[]) {
  return Number(roasts.filter(r => r.completed !== false && r.greenGrams > 0)
    .reduce((sum, r) => sum + r.greenGrams, 0).toFixed(2))
}

function checkBeanStock(bean: Bean, db: CoffeeData) {
  if (bean.kind !== 'green' && bean.kind !== 'purchased_roasted') throw new Error('请选择豆子类型')
  if (!Number.isFinite(bean.weightGrams) || bean.weightGrams <= 0) throw new Error('购入克数须为正数')
  if (bean.kind === 'green') {
    if (usedGreenGrams(db.roasts.filter(r => r.beanId === bean.id)) > bean.weightGrams) {
      throw new Error('购入克数不能小于已使用的生豆克数')
    }
  } else {
    if (bean.remainingGrams != null && (!Number.isFinite(bean.remainingGrams) || bean.remainingGrams < 0)) {
      throw new Error('剩余克数须为非负数')
    }
    if (purchasedStock(bean, db.brews) > bean.weightGrams) throw new Error('剩余克数不能超过购入克数，请核对库存')
  }
}

function checkRoastStock(db: CoffeeData, roast: RoastBatch) {
  const bean = db.beans.find(b => b.id === roast.beanId)
  if (bean?.kind !== 'green') throw new Error('只有生豆可以烘焙')
  if (!Number.isFinite(roast.greenGrams) || !Number.isFinite(roast.outGrams) ||
      roast.outGrams <= 0 || roast.outGrams > roast.greenGrams) throw new Error('请核对投豆和出豆克数')
  const others = db.roasts.filter(r => r.beanId === bean.id && r.id !== roast.id)
  if (others.some(r => !(0 < r.outGrams && r.outGrams <= r.greenGrams))) throw new Error('请先核对历史炉次库存')
  if (Number((usedGreenGrams(others) + roast.greenGrams).toFixed(2)) > bean.weightGrams) {
    throw new Error('生豆用量超出购入克数')
  }
  if (roast.outGrams < Number(roastedGramsUsed(roast.id, db.brews).toFixed(2))) throw new Error('出豆克数不能小于该炉已用粉量')
}

function checkBrewStock(db: CoffeeData, brew: BrewRecord, previous?: BrewRecord) {
  const bean = db.beans.find(item => item.id === brew.beanId)
  if (!bean?.kind) throw new Error('请先确认豆子类型')
  const dose = brew.params?.doseGrams
  if (!Number.isFinite(dose) || dose <= 0) throw new Error('粉量须为正数')
  // 更正用量时先排除原记录，避免重复扣减。
  const others = previous ? db.brews.filter(item => item !== previous) : db.brews
  let available: number
  if (bean.kind === 'green') {
    const roast = db.roasts.find(r => r.id === brew.roastBatchId && r.beanId === bean.id && r.completed)
    if (!roast) throw new Error('生豆冲煮需选择已完成的烘焙炉次')
    available = roastedStock(roast, others)
  } else {
    if (brew.roastBatchId) throw new Error('成品豆冲煮无需关联炉次')
    if (!brew.stockTracked) return // 历史冲煮已包含在盘点余量中
    available = purchasedStock(bean, others)
  }
  if (dose > available) throw new Error(`库存不足，仅剩 ${available} g，请调整粉量`)
}

/** 豆子响应补全：库存汇总 + 每克成本 + 养豆阶段（与后端 app/api/beans.py 的 _bean_payload 对齐）。 */
function beanPayload(bean: Bean, db: CoffeeData): Bean {
  const roasts = db.roasts.filter(r => r.beanId === bean.id)
  const used = usedGreenGrams(roasts)
  const purchased = bean.weightGrams || 0
  const isGreen = bean.kind === 'green'
  const pending = isGreen && (used > purchased || roasts.some(r => !(0 < r.outGrams && r.outGrams <= r.greenGrams)))

  const costPerGram =
    bean.purchaseCostCents != null && purchased > 0
      ? Math.round((bean.purchaseCostCents / 100 / purchased) * 10000) / 10000
      : undefined

  const roastDate = isGreen
    ? (roasts.filter(r => r.completed !== false).sort((a, b) => (b.roastDate > a.roastDate ? 1 : -1))[0]?.roastDate ?? null)
    : bean.roastDate

  return {
    ...bean,
    roastLevel: isGreen ? null : bean.roastLevel,
    imageUrl: bean.sourceFileKey
      ? db.uploads.find(upload => upload.objectKey === bean.sourceFileKey)?.url ?? bean.imageUrl
      : bean.imageUrl,
    usedGreenGrams: isGreen ? (pending ? undefined : used) : undefined,
    remainingGrams: isGreen ? (pending ? undefined : Math.max(Number((purchased - used).toFixed(2)), 0))
      : bean.kind === 'purchased_roasted' ? purchasedStock(bean, db.brews) : bean.remainingGrams,
    stockPending: isGreen ? pending : false,
    costPerGram,
    restStage: restStageInfo(roastDate)
  }
}

function matches(brew: BrewRecord, params: RequestOptions['params']) {
  if (!params) return true
  if (params.method && brew.method !== params.method) return false
  if (params.beanId && brew.beanId !== params.beanId) return false
  if (params.from && brew.brewDate < String(params.from)) return false
  if (params.to && brew.brewDate > String(params.to)) return false
  return true
}

function notFound(what: string): never {
  throw Object.assign(new Error(`${what}不存在`), {
    code: 'NOT_FOUND',
    message: `${what}不存在`
  })
}

/** 供各端本地存储复用的业务操作。 */
export function createCoffeeHandler(db: CoffeeData, nextId: (prefix: string) => string, removed: string[] = []) {
  return {
    request<T>(options: RequestOptions): T {
      const changePhotos = (options.method === 'PATCH' || options.method === 'DELETE') &&
        /^\/(beans|equipment|roasts|brews)\/[^/]+$/.test(options.url)
      const before = changePhotos ? referencedPhotos(db) : null
      const result = execute<T>(options)
      if (before) {
        const after = referencedPhotos(db)
        const unused = [...before].filter(key => !after.has(key))
        if (unused.length) {
          db.uploads = db.uploads.filter(upload => !unused.includes(upload.objectKey))
          removed.push(...unused)
        }
      }
      return result
    }
  }

  function execute<T>(options: RequestOptions): T {
    const { method = 'GET', url, data, params } = options
    const body = (data ?? {}) as Record<string, any>

    if (url === '/recipes' || url.startsWith('/recipes/')) {
      return recipeRequest<T>(options, db.recipes ??= [], () => nextId('rc'))
    }

    // 元数据
    if (url === '/methods') {
      return { items: BREW_METHODS } as T
    }

    if (url === '/flavor-wheel') {
      if (method === 'PATCH') {
        validateFlavorCategories(body.categories)
        db.flavorCategories = upgradeFlavorColors(JSON.parse(JSON.stringify(body.categories)))
      }
      return { version: 'SCA-2016-WCR', categories: upgradeFlavorColors(db.flavorCategories ?? FLAVOR_CATEGORIES), defects: FLAVOR_DEFECTS } as T
    }


    // 养豆事件：/beans/{beanId}/rest-events
    if (url.includes('/rest-events')) {
      const parts = url.split('/')
      const beanId = parts[2]
      const eventId = parts[4]
      const bean = db.beans.find(b => b.id === beanId)
      if (!bean) notFound('豆子')

      if (method === 'GET') {
        return {
          items: db.restEvents.filter(e => e.beanId === beanId).sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1))
        } as T
      }
      const idx = db.restEvents.findIndex(e => e.id === eventId && e.beanId === beanId)
      if ((method === 'PATCH' || method === 'DELETE') && idx < 0) notFound('养豆事件')
      if (method === 'POST' || method === 'PATCH') {
        const roastId = 'roastBatchId' in body ? body.roastBatchId : db.restEvents[idx]?.roastBatchId
        if (!bean.kind) throw new Error('请先确认豆子类型')
        if (bean.kind === 'green' && !db.roasts.some(r => r.id === roastId && r.beanId === beanId && r.completed)) {
          throw new Error('请选择这支豆子已完成的烘焙炉次')
        }
        if (bean.kind === 'purchased_roasted' && roastId) throw new Error('成品豆养豆无需关联炉次')
      }
      if (method === 'POST') {
        const event = {
          ...body,
          id: nextId('re'),
          beanId,
          occurredAt: body.occurredAt ?? now(),
          createdAt: now(),
          updatedAt: now()
        } as RestEvent
        db.restEvents.unshift(event)
        return event as T
      }
      if (method === 'PATCH' && eventId) {
        db.restEvents[idx] = { ...db.restEvents[idx], ...body, id: eventId, beanId, updatedAt: now() }
        return db.restEvents[idx] as T
      }
      if (method === 'DELETE' && eventId) {
        db.restEvents.splice(idx, 1)
        return { ok: true } as T
      }
    }

    // 豆子
    if (url === '/beans' && method === 'GET') {
      return { items: db.beans.map(bean => beanPayload(bean, db)) } as T
    }
    if (url === '/beans' && method === 'POST') {
      const bean = {
        ...(body as Partial<Bean>),
        tags: body.tags ?? [],
        id: nextId('bn'),
        createdAt: now(),
        updatedAt: now()
      } as Bean
      checkBeanStock(bean, db)
      db.beans.unshift(bean)
      return beanPayload(bean, db) as T
    }
    if (/^\/beans\/[^/]+$/.test(url) && method === 'GET') {
      const id = url.split('/')[2]
      const bean = db.beans.find(b => b.id === id)
      if (!bean) notFound('豆子')
      return { ...beanPayload(bean, db), kindLocked: kindLocked(bean, db) } as T
    }
    if (url.startsWith('/beans/') && method === 'PATCH') {
      const id = url.split('/')[2]
      const idx = db.beans.findIndex(b => b.id === id)
      if (idx < 0) notFound('豆子')
      const previous = db.beans[idx]
      const bean = { ...previous, ...body, id, updatedAt: now() }
      if (bean.kind !== previous.kind && kindLocked(previous, db)) {
        throw new Error('已有冲煮、烘焙或养豆记录，不能更改豆子类型')
      }
      if (bean.kind === 'purchased_roasted' && body.remainingGrams != null) {
        bean.stockBaseGrams = body.remainingGrams + purchasedGramsUsed(id, db.brews)
      }
      if ('kind' in body || 'weightGrams' in body || 'remainingGrams' in body) checkBeanStock(bean, db)
      db.beans[idx] = bean
      return { ...beanPayload(bean, db), kindLocked: kindLocked(bean, db) } as T
    }
    if (/^\/beans\/[^/]+$/.test(url) && method === 'DELETE') {
      const id = url.split('/')[2]
      db.beans = db.beans.filter(bean => bean.id !== id)
      db.brews = db.brews.filter(brew => brew.beanId !== id)
      db.roasts = db.roasts.filter(roast => roast.beanId !== id)
      db.restEvents = db.restEvents.filter(event => event.beanId !== id)
      return { ok: true } as T
    }
    if (url.startsWith('/beans/') && url.endsWith('/brews')) {
      const id = url.split('/')[2]
      return { items: db.brews.filter(b => b.beanId === id) } as T
    }
    if (url.startsWith('/beans/') && url.endsWith('/roasts')) {
      const id = url.split('/')[2]
      return { items: db.roasts.filter(r => r.beanId === id) } as T
    }

    // 冲煮
    if (url === '/brews' && method === 'GET') {
      const list = db.brews.filter(b => matches(b, params))
      return paginateBrews(list, params?.limit, params?.cursor) as T
    }
    if (url === '/brews' && method === 'POST') {
      const methodMeta = BREW_METHODS.find(m => m.id === body.method)
      if (!methodMeta) notFound('冲煮方式')
      const brew = {
        ...body,
        stockTracked: true,
        id: nextId('br'),
        brewDate: body.brewDate ?? now(),
        curve: body.curve ?? generatePlanCurve(
          body.steps?.length ? body.steps : methodMeta.defaultSteps, body.params?.brewSeconds ?? 180
        ),
        createdAt: now(),
        updatedAt: now()
      } as BrewRecord
      checkBrewStock(db, brew)
      db.brews.unshift(brew)
      return brew as T
    }
    if (url === '/brews/derive-curve' && method === 'POST') {
      const methodMeta = BREW_METHODS.find(m => m.id === body.method)
      if (!methodMeta) notFound('冲煮方式')
      const steps = body.steps?.length ? body.steps : methodMeta.defaultSteps
      const curve = generatePlanCurve(steps, body.params?.brewSeconds ?? 180)
      return { points: curve.points, stages: curve.stages, meta: { generator: 'mock-plan-v1' } } as T
    }
    if (url === '/brews/compare' && method === 'POST') {
      const ids: string[] = body.brewIds || []
      const brews = db.brews.filter(b => ids.includes(b.id))
      return {
        brews,
        paramDiff: [],
        flavorDiff: [],
        curves: brews.map(b => ({ id: b.id, points: b.curve.points }))
      } as T
    }
    if (url.startsWith('/brews/') && url.endsWith('/diagnosis') && method === 'GET') {
      const id = url.split('/')[2]
      const brew = db.brews.find(b => b.id === id)
      if (!brew) notFound('冲煮记录')
      return diagnose(METHOD_MAP[brew.method], brew.flavor) as T
    }
    if (url.startsWith('/brews/') && method === 'GET') {
      const id = url.split('/')[2]
      const brew = db.brews.find(b => b.id === id)
      if (!brew) notFound('冲煮记录')
      return brew as T
    }
    if (url.startsWith('/brews/') && method === 'PATCH') {
      const id = url.split('/')[2]
      const idx = db.brews.findIndex(b => b.id === id)
      if (idx < 0) notFound('冲煮记录')
      const brew = db.brews[idx]
      const updated = { ...brew, ...body, id, params: { ...brew.params, ...body.params },
        stockTracked: brew.stockTracked, updatedAt: now() }
      if (updated.beanId !== brew.beanId || updated.roastBatchId !== brew.roastBatchId ||
          updated.params.doseGrams !== brew.params.doseGrams) checkBrewStock(db, updated, brew)
      db.brews[idx] = updated
      return updated as T
    }
    if (url.startsWith('/brews/') && method === 'DELETE') {
      const id = url.split('/')[2]
      const idx = db.brews.findIndex(b => b.id === id)
      if (idx < 0) notFound('冲煮记录')
      db.brews.splice(idx, 1)
      return { ok: true } as T
    }

    // 烘豆
    if (url === '/roasts' && method === 'GET') {
      return { items: db.roasts } as T
    }
    if (url === '/roasts' && method === 'POST') {
      const submissionId = body.submissionId
      const existing = submissionId && db.roasts.find(roast => roast.id === `rb_${submissionId}`)
      if (existing && existing.beanId !== body.beanId) throw new Error('炉次编号已存在')
      if (existing) return existing as T
      // 请求体的 curve 是点数组，落库后读取形态是对象 —— 模拟后端的转换
      const payload = body as Partial<RoastBatch> & { curve?: RoastCurvePoint[] }
      const { curve: points, ...rest } = payload
      const id = submissionId ? `rb_${submissionId}` : nextId('rb')
      const roast = {
        ...rest,
        id,
        completed: !!rest.events?.some(e => e.type === 'drop' && e.atSecond > 0) &&
          (rest.outGrams ?? 0) > 0 && (rest.outGrams ?? 0) <= (rest.greenGrams ?? 0),
        curve: points
          ? {
              id: `cv_${id}`,
              ownerType: 'roast',
              ownerId: id,
              source: 'keypoint',
              xAxis: 'time',
              unit: 'second',
              points,
              events: rest.events ?? []
            }
          : undefined
      } as RoastBatch
      checkRoastStock(db, roast)
      if (roast.peakWindow != null && (!roast.completed || !validPeakWindow(roast.peakWindow))) {
        throw new Error('赏味期须绑定已完成炉次，结束日不得早于开始日')
      }
      Object.assign(roast, computeRoastMetrics(roast), { developmentSeconds: developmentSeconds(roast.events ?? [], roast.developmentSeconds) })
        if (roast.developmentSeconds != null && (!Number.isInteger(roast.developmentSeconds) || roast.developmentSeconds < 0 || roast.developmentSeconds > roast.totalSeconds)) throw new Error('发展时长不能超过总时长')
      db.roasts.unshift(roast)
      return roast as T
    }
    if (url.startsWith('/roasts/') && method === 'GET') {
      const id = url.split('/')[2]
      const roast = db.roasts.find(r => r.id === id)
      if (!roast) notFound('烘焙批次')
      return roast as T
    }
    if (url.startsWith('/roasts/') && (method === 'PATCH' || method === 'DELETE')) {
      const id = url.split('/')[2]
      const index = db.roasts.findIndex(roast => roast.id === id)
      if (index < 0) notFound('烘焙批次')
      if (method === 'DELETE') {
        const cascade = params?.cascade === true || params?.cascade === 'true'
        if (!cascade && (db.brews.some(brew => brew.roastBatchId === id) ||
          db.restEvents.some(event => event.roastBatchId === id))) {
          throw new Error('请先处理关联的冲煮和养豆记录')
        }
        if (cascade) {
          db.brews = db.brews.filter(brew => brew.roastBatchId !== id)
          db.restEvents = db.restEvents.filter(event => event.roastBatchId !== id)
        }
        db.roasts.splice(index, 1)
        return { ok: true } as T
      }
      const roast = { ...db.roasts[index], ...body, id } as RoastBatch
      if (roast.beanId !== db.roasts[index].beanId) throw new Error('不能更改炉次所属豆子')
      if (Array.isArray(body.curve)) roast.curve = { ...db.roasts[index].curve, source: 'keypoint', points: body.curve, events: roast.events }
      else if (roast.curve) roast.curve = { ...roast.curve, events: roast.events }
      roast.completed = !!roast.events?.some(event => event.type === 'drop' && event.atSecond > 0) && 0 < roast.outGrams && roast.outGrams <= roast.greenGrams
      if (!roast.completed && (db.brews.some(item => item.roastBatchId === id) || db.restEvents.some(item => item.roastBatchId === id))) {
        throw new Error('已有冲煮或养豆记录的炉次须保持已完成')
      }
      if (roast.peakWindow != null && (!roast.completed || !validPeakWindow(roast.peakWindow))) {
        throw new Error('赏味期须绑定已完成炉次，结束日不得早于开始日')
      }
      if ('greenGrams' in body || 'outGrams' in body || roast.completed !== db.roasts[index].completed) checkRoastStock(db, roast)
      Object.assign(roast, computeRoastMetrics(roast), { developmentSeconds: developmentSeconds(roast.events ?? [], roast.developmentSeconds) })
        if (roast.developmentSeconds != null && (!Number.isInteger(roast.developmentSeconds) || roast.developmentSeconds < 0 || roast.developmentSeconds > roast.totalSeconds)) throw new Error('发展时长不能超过总时长')
      db.roasts[index] = roast
      return roast as T
    }

    // 器具
    if (url === '/equipment' && method === 'GET') {
      return { items: db.equipment } as T
    }
    if (url === '/equipment' && method === 'POST') {
      const equipment = {
        ...body,
        id: nextId('eq'),
        createdAt: now()
      } as Equipment
      db.equipment.push(equipment)
      return equipment as T
    }
    if (url.startsWith('/equipment/') && method === 'PATCH') {
      const id = url.split('/')[2]
      const idx = db.equipment.findIndex(e => e.id === id)
      if (idx < 0) notFound('器具')
      db.equipment[idx] = { ...db.equipment[idx], ...body }
      return db.equipment[idx] as T
    }
    if (url.startsWith('/equipment/') && method === 'DELETE') {
      const id = url.split('/')[2]
      const idx = db.equipment.findIndex(e => e.id === id)
      if (idx < 0) notFound('器具')
      db.equipment.splice(idx, 1)
      return { ok: true } as T
    }

    /* ---- 图片上传（Mock：后端直传协议在本地模拟，真实模式由后端对接对象存储） ---- */
    if (url === '/uploads/presign' && method === 'POST') {
      const objectKey = body.filename || `brew/${Date.now()}.jpg`
      return {
        objectKey,
        uploadUrl: '',
        publicUrl: '',
        headers: {}
      } as T
    }
    if (url === '/uploads' && method === 'POST') {
      const dataUri = body.dataUri as string
      const image: BrewImage = {
        id: nextId('img'),
        objectKey: (body.filename as string) || `brew/${Date.now()}.jpg`,
        url: dataUri,
        sizeBytes: (body.sizeBytes as number) || 0
      }
      db.uploads.push(image)
      return image as T
    }
    if (url === '/uploads' && method === 'DELETE') {
      const key = params?.objectKey as string | undefined
      if (!key || referencedPhotos(db).has(key)) throw new Error('照片仍在使用中')
      db.uploads = db.uploads.filter(u => u.objectKey !== key)
      return { ok: true } as T
    }

    if (url === '/uploads/cleanup' && method === 'POST') {
      const refs = referencedPhotos(db)
      // 其他网页可能正在保存，跳过最近一天上传的照片。
      const cutoff = Date.now() - 86400000
      const previousCount = db.uploads.length
      db.uploads = db.uploads.filter(upload => {
        const key = upload.objectKey
        const timestamp = /^(?:bean|brew|equipment)\/(\d{13})-/.exec(key)?.[1]
        if (!timestamp || Number(timestamp) >= cutoff || refs.has(key)) return true
        removed.push(key)
        return false
      })
      return { count: previousCount - db.uploads.length } as T
    }

    // 统计
    if (url === '/stats/summary') {
      const today = now().slice(0, 10)
      const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
      const weekBrews = db.brews.filter(b => b.brewDate >= weekAgo)
      const scored = weekBrews.filter(b => Number.isFinite(b.flavor?.overall))
      const avg = scored.length
        ? scored.reduce((s, b) => s + b.flavor.overall, 0) / scored.length
        : 0
      const byMethod: Record<string, number> = {}
      weekBrews.forEach(b => {
        byMethod[b.method] = (byMethod[b.method] || 0) + 1
      })
      return {
        today: {
          brewCount: db.brews.filter(b => b.brewDate.slice(0, 10) === today).length,
          roastCount: 0,
          avgFlavor: Number(avg.toFixed(1))
        },
        week: { brewCount: weekBrews.length, avgFlavor: Number(avg.toFixed(1)), byMethod },
        restingBeans: db.beans.flatMap(bean => {
          const sources = bean.kind === 'green'
            ? db.roasts.filter(roast => roast.beanId === bean.id && roast.completed)
              .map(roast => ({ roastDate: roast.roastDate, roastBatchId: roast.id, batchNo: roast.batchNo }))
            : [{ roastDate: bean.roastDate }]
          return sources.flatMap(source => {
            const info = restStageInfo(source.roastDate)
            if (info.days == null || !info.roastDate || info.stage === 'unknown') return []
            return [{
              ...source, beanId: bean.id, name: bean.name, roastDate: info.roastDate,
              daysSinceRoast: info.days, stage: info.stage
            }]
          })
        }),
        activeSession: null
      } as T
    }

    throw Object.assign(new Error(`Mock 未实现该端点：${method} ${url}`), {
      code: 'NOT_IMPLEMENTED',
      message: `Mock 未实现该端点：${method} ${url}`
    })
  }
}

export const createCoffeeTransport = (db: CoffeeData, nextId: (prefix: string) => string, removed?: string[]): Transport => ({
  async request<T>(options: RequestOptions): Promise<T> {
    return createCoffeeHandler(db, nextId, removed).request<T>(options)
  }
})

let seq = 100
export const mockTransport = createCoffeeTransport(fixtures, prefix =>
  `${prefix}_${String(++seq).padStart(4, '0')}`
)
