import Taro from '@tarojs/taro'
import { BEAN_CARD_PROMPT, parseBeanCard } from '../domain/beanCard'
import { compressImageToDataUri, type PickedImage } from '../platform/image'

export interface BeanVisionConfig {
  endpoint: string
  model: string
  apiKey: string
}

type VisionConnection = Pick<BeanVisionConfig, 'endpoint' | 'apiKey'>
type VisionResource = 'chat/completions' | 'models'

const configKey = 'ppcoffe.beanVision'

export function readBeanVisionConfig(): BeanVisionConfig {
  try {
    const saved = Taro.getStorageSync(configKey) as Partial<BeanVisionConfig> | undefined
    return {
      endpoint: saved?.endpoint ?? 'https://api.openai.com/v1',
      model: saved?.model ?? '',
      apiKey: saved?.apiKey ?? ''
    }
  } catch {
    return { endpoint: 'https://api.openai.com/v1', model: '', apiKey: '' }
  }
}

export function beanVisionEndpoint(raw: string, resource: VisionResource = 'chat/completions') {
  let url: URL
  try { url = new URL(raw.trim()) } catch { throw new Error('请输入完整的接口地址') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('接口地址须为 HTTP(S) URL，密钥请单独填写')
  }
  const path = url.pathname.replace(/\/+$/, '')
  const basePath = path ? path.replace(/\/(?:chat\/completions|models)$/, '') : '/v1'
  url.pathname = `${basePath}/${resource}`
  return url.toString()
}

export function saveBeanVisionConfig(config: BeanVisionConfig) {
  beanVisionEndpoint(config.endpoint)
  if (!config.model.trim()) throw new Error('请输入支持图片输入的模型名')
  Taro.setStorageSync(configKey, {
    endpoint: config.endpoint.trim(),
    model: config.model.trim(),
    apiKey: config.apiKey.trim()
  })
}

interface CompletionResponse {
  choices?: { message?: { content?: string | null } }[]
}

async function requestBeanVision<T>(connection: VisionConnection, resource: VisionResource, data?: object): Promise<T> {
  const url = beanVisionEndpoint(connection.endpoint, resource)
  const method = resource === 'models' ? 'GET' : 'POST'
  const timeout = resource === 'models' ? 15000 : 60000
  const headers: Record<string, string> = {}
  if (data) headers['Content-Type'] = 'application/json'
  if (connection.apiKey.trim()) headers.Authorization = `Bearer ${connection.apiKey.trim()}`
  let status: number
  let result: T
  try {
    if (process.env.TARO_ENV === 'h5' && process.env.TARO_APP_API_MODE === 'local') {
      const { CapacitorHttp } = await import('@capacitor/core')
      const response = await CapacitorHttp.request({ url, method, headers, data, connectTimeout: 15000, readTimeout: timeout, disableRedirects: true })
      status = response.status
      result = response.data
    } else {
      const response = await Taro.request<T>({ url, method, header: headers, data, timeout })
      status = response.statusCode
      result = response.data
    }
  } catch {
    throw new Error('连接识别接口失败，请检查地址、网络和跨域设置')
  }
  if (status === 401 || status === 403) throw new Error('识别接口拒绝访问，请检查密钥和模型权限')
  if (status === 404 && resource === 'models') throw new Error('该接口未提供模型列表，可手动填写模型名')
  if (status < 200 || status >= 300) throw new Error(`识别接口请求失败（HTTP ${status}）`)
  return result
}

export async function listBeanVisionModels(connection: VisionConnection): Promise<string[]> {
  const result = await requestBeanVision<{ data?: { id?: unknown }[] }>(connection, 'models')
  if (!Array.isArray(result?.data)) throw new Error('接口返回的模型列表格式不正确，可手动填写模型名')
  const ids = result.data.flatMap(item => typeof item?.id === 'string' && item.id.trim() ? [item.id.trim()] : [])
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b))
}

export async function recognizeBeanCard(config: BeanVisionConfig, image: PickedImage) {
  const dataUri = image.path.startsWith('data:image/jpeg;base64,') ? image.path : await compressImageToDataUri(image.path, 1800)
  if (!/^data:image\/(?:jpeg|png|webp|gif);base64,/.test(dataUri)) throw new Error('请选择 JPG、PNG、WebP 或 GIF 图片')
  const result = await requestBeanVision<CompletionResponse>(config, 'chat/completions', {
    model: config.model,
    messages: [
      { role: 'system', content: BEAN_CARD_PROMPT },
      { role: 'user', content: [
        { type: 'text', text: '读取这张豆卡。' },
        { type: 'image_url', image_url: { url: dataUri } }
      ] }
    ]
  })
  const text = result?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) throw new Error('识别接口没有返回豆卡文本，请确认模型支持图片')
  return parseBeanCard(text)
}
