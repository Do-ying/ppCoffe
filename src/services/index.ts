import type {
  Bean,
  BrewImage,
  BrewMethod,
  BrewRecord,
  Equipment,
  FlavorDefect,
  Recipe,
  RestEvent,
  RestEventType,
  RoastBatch,
  RoastBatchPayload
} from '../domain/types'
import type { FlavorCategory } from '../domain/flavor'
import type { Diagnosis } from '../domain/diagnosis'
import type { BrewPage } from '../domain/brewPagination'
import { createClient, realTransport, type HttpClient, type RequestOptions, type Transport } from './http'
import { mockTransport } from '../mock/db'

/**
 * 服务层：一个端点一个函数，页面只依赖这里的语义化 API。
 * mock / real / cloud 三种传输层在此切换，业务代码无感知。
 *
 *   mock  —— 浏览器内存数据，无后端也能演示
 *   real  —— 自建 Flask 后端（HTTP）
 *   cloud —— WorkBuddy 云服务（云数据库），数据真正持久化
 */

const API_MODE = (process.env.TARO_APP_API_MODE || 'mock') as 'mock' | 'real' | 'cloud' | 'local' | 'browser'

export const isMockMode = API_MODE === 'mock'
export const isCloudMode = API_MODE === 'cloud'
export const isLocalMode = API_MODE === 'local'
export const isBrowserMode = API_MODE === 'browser'

/**
 * 云服务传输层按需加载。
 *
 * SDK 依赖浏览器环境，用动态 import 把它拆成独立 chunk：
 * 小程序端走 mock / real 时不会执行到它，避免把云 SDK 拉进小程序运行时。
 */
const lazyCloudTransport: Transport = {
  request: async <T>(options: RequestOptions): Promise<T> => {
    const { cloudRequest } = await import('./cloud/transport')
    return cloudRequest<T>(options)
  }
}

const lazyLocalTransport: Transport = {
  request: async <T>(options: RequestOptions): Promise<T> => {
    const { localTransport } = await import('./local')
    return localTransport.request<T>(options)
  }
}

export const client: HttpClient = createClient(
  isBrowserMode ? { async request<T>(options: RequestOptions) {
    const { browserTransport } = await import('./browser')
    return browserTransport.request<T>(options)
  } } : isLocalMode ? lazyLocalTransport : isCloudMode ? lazyCloudTransport : isMockMode ? mockTransport : realTransport
)

export interface BeanList {
  items: Bean[]
}
export type BrewList = BrewPage
export interface RoastList {
  items: RoastBatch[]
}
export interface MethodList {
  items: BrewMethod[]
}
export interface FlavorWheel {
  version: string
  categories: FlavorCategory[]
  defects: FlavorDefect[]
}

export interface SummaryBean {
  beanId: string
  roastBatchId?: string
  batchNo?: string
  name: string
  roastDate: string
  daysSinceRoast: number
  stage: 'resting' | 'peak' | 'fading'
}

export interface StatsSummary {
  today: { brewCount: number; roastCount: number; avgFlavor: number }
  week: { brewCount: number; avgFlavor: number; byMethod: Record<string, number> }
  restingBeans: SummaryBean[]
  activeSession: { type: 'brew' | 'roast'; id: string } | null
}

export interface DerivedCurve {
  points: { t: number; w: number; flow: number; stage: string }[]
  stages: { from: number; to: number; label: string; stage: string }[]
  meta: { generator: string; pointCount?: number }
}

export interface EquipmentList {
  items: Equipment[]
}

/**
 * 上传目标
 *
 * 具体对象存储（MinIO / S3 / OSS…）由后端决定，前端只消费这四个字段，
 * 不绑定任何存储实现细节。
 */
export interface UploadTarget {
  /** 对象键 */
  objectKey: string
  /** 直传地址（预签名 PUT） */
  uploadUrl: string
  /** 访问地址 */
  publicUrl: string
  headers?: Record<string, string>
}

/** 库存与归档需要完整记录，逐页读取，避免只计算最近一页。 */
async function allRecords<T>(url: string, params: RequestOptions['params'] = {}) {
  const items: T[] = []
  let cursor: string | null | undefined
  do {
    const page = await client.get<{ items: T[]; pagination?: { nextCursor?: string | null } }>(url,
      { ...params, limit: 100, cursor: cursor ?? undefined })
    items.push(...page.items)
    cursor = page.pagination?.nextCursor
  } while (cursor)
  return { items }
}

export const api = {
  /* 元数据 */
  methods: () => client.get<MethodList>('/methods'),
  flavorWheel: () => client.get<FlavorWheel>('/flavor-wheel'),
  updateFlavorWheel: (categories: FlavorCategory[]) => client.patch<FlavorWheel>('/flavor-wheel', { categories }),

  /* 豆子 */
  listBeans: () => allRecords<Bean>('/beans'),
  listNewestBeans: () => allRecords<Bean>('/beans', { sort: '-createdAt' }),
  getBean: (id: string) => client.get<Bean>(`/beans/${id}`),
  createBean: (data: Partial<Bean>) => client.post<Bean>('/beans', data),
  updateBean: (id: string, data: Partial<Bean>) => client.patch<Bean>(`/beans/${id}`, data),
  deleteBean: (id: string) => client.del<{ ok: boolean }>(`/beans/${id}`),
  beanBrews: (id: string) => allRecords<BrewRecord>(`/beans/${id}/brews`),
  beanRoasts: (id: string) => allRecords<RoastBatch>(`/beans/${id}/roasts`),

  /* 养豆事件 */
  listRestEvents: (beanId: string) =>
    client.get<{ items: RestEvent[] }>(`/beans/${beanId}/rest-events`),
  createRestEvent: (
    beanId: string,
    data: {
      type: RestEventType
      roastBatchId?: string
      occurredAt?: string
      note?: string
    }
  ) => client.post<RestEvent>(`/beans/${beanId}/rest-events`, data),
  updateRestEvent: (
    beanId: string,
    eventId: string,
    data: {
      type?: RestEventType
      roastBatchId?: string | null
      occurredAt?: string
      note?: string
    }
  ) => client.patch<RestEvent>(`/beans/${beanId}/rest-events/${eventId}`, data),
  deleteRestEvent: (beanId: string, eventId: string) =>
    client.del<{ ok: boolean }>(`/beans/${beanId}/rest-events/${eventId}`),

  /* 冲煮 */
  listBrews: (params?: { method?: string; beanId?: string; from?: string; to?: string; limit?: number; cursor?: string }) =>
    client.get<BrewList>('/brews', params),
  listAllBrews: () => allRecords<BrewRecord>('/brews'),
  getBrew: (id: string) => client.get<BrewRecord>(`/brews/${id}`),
  createBrew: (data: Partial<BrewRecord>) => client.post<BrewRecord>('/brews', data),
  updateBrew: (id: string, data: Partial<BrewRecord>) => client.patch<BrewRecord>(`/brews/${id}`, data),
  deleteBrew: (id: string) => client.del<{ ok: boolean }>(`/brews/${id}`),
  deriveCurve: (data: {
    method: string
    params: Record<string, number>
    steps?: { atSecond: number; toGrams: number; label?: string; stage?: string }[]
  }) => client.post<DerivedCurve>('/brews/derive-curve', data),
  getDiagnosis: (id: string) => client.get<Diagnosis>(`/brews/${id}/diagnosis`),

  async listRecipes(method: string) {
    const items: Recipe[] = []
    let cursor: string | null | undefined
    do {
      const page = await client.get<{ items: Recipe[]; pagination?: { nextCursor?: string | null } }>(
        '/recipes', { method, limit: 100, cursor: cursor ?? undefined }
      )
      items.push(...page.items)
      cursor = page.pagination?.nextCursor
    } while (cursor)
    return { items }
  },
  getRecipe: (id: string) => client.get<Recipe>(`/recipes/${encodeURIComponent(id)}`),
  createRecipe: (data: Omit<Recipe, 'id' | 'createdAt'>) => client.post<Recipe>('/recipes', data),
  updateRecipe: (id: string, data: Partial<Recipe>) => client.patch<Recipe>(`/recipes/${encodeURIComponent(id)}`, data),
  deleteRecipe: (id: string) => client.del<{ ok: boolean }>(`/recipes/${encodeURIComponent(id)}`),

  /* 烘豆 */
  listRoasts: () => allRecords<RoastBatch>('/roasts'),
  getRoast: (id: string) => client.get<RoastBatch>(`/roasts/${id}`),
  deleteRoast: (id: string, cascade = false) => client.del<{ ok: boolean }>(`/roasts/${id}`, cascade ? { cascade: true } : undefined),
  // 请求体的 curve 是采样点数组（与读取时的对象形态不同）—— 见 RoastBatchPayload
  createRoast: (data: RoastBatchPayload) => client.post<RoastBatch>('/roasts', data),
  updateRoast: (id: string, data: Partial<RoastBatchPayload>) =>
    client.patch<RoastBatch>(`/roasts/${id}`, data),

  /* 器具 */
  listEquipment: () => client.get<EquipmentList>('/equipment'),
  createEquipment: (data: Partial<Equipment>) => client.post<Equipment>('/equipment', data),
  updateEquipment: (id: string, data: Partial<Equipment>) =>
    client.patch<Equipment>(`/equipment/${id}`, data),
  deleteEquipment: (id: string) => client.del<{ ok: boolean }>(`/equipment/${id}`),

  /* 图片上传（存储由后端决定，前端只认返回的 url / objectKey） */
  presignUpload: (data: {
    filename: string
    contentType?: string
    sizeBytes?: number
    /** 用途前缀：brew / bean，决定对象键的第一段 */
    purpose?: string
  }) => client.post<UploadTarget>('/uploads/presign', data),
  createUpload: (data: {
    filename: string
    dataUri?: string
    sizeBytes?: number
    purpose?: string
  }) => client.post<BrewImage>('/uploads', data),
  deleteUpload: (objectKey: string) => client.del<{ ok: boolean }>('/uploads', { objectKey }),

  /* 统计 */
  statsSummary: () => client.get<StatsSummary>('/stats/summary')
}
