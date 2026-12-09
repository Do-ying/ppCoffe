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
const diagnosticsKey = 'ppcoffe.beanVision.calls'

interface VisionCall {
  startedAt: number
  durationMs: number
  origin: string
  path: string
  status?: number
  code?: string
  requestId?: string
  outcome: string
  detail?: string
}

export function readBeanVisionCalls(): Partial<Record<VisionResource, VisionCall>> {
  try {
    return Taro.getStorageSync(diagnosticsKey) || {}
  } catch {
    return {}
  }
}

function saveBeanVisionCall(resource: VisionResource, call: VisionCall) {
  try {
    const calls = readBeanVisionCalls()
    if ((calls[resource]?.startedAt ?? 0) <= call.startedAt) {
      Taro.setStorageSync(diagnosticsKey, { ...calls, [resource]: call })
    }
  } catch {
    // 诊断记录不影响识别结果。
  }
}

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

function diagnosticId(value: unknown, apiKey: string) {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value
  if (typeof id === 'string' && /^[\w.-]{1,120}$/.test(id) && (!apiKey || !id.includes(apiKey))) return id
  return undefined
}

function networkError(error: unknown, native: boolean) {
  const cause = error as { message?: string; errMsg?: string; code?: unknown } | undefined
  const hint = `${cause?.message ?? cause?.errMsg ?? ''} ${cause?.code ?? ''}`
  if (/timed?\s*out|timeout|超时|-1001/i.test(hint)) return '接口请求超时'
  if (/App Transport Security|cleartext|https required|安全传输|-1022/i.test(hint)) return '系统拦截了 HTTP 连接，请填写 HTTPS 接口地址'
  if (/certificate|TLS|SSL|证书|-120[0-6]/i.test(hint)) return 'HTTPS 握手失败，请检查接口证书'
  if (/hostname|DNS|server with the specified hostname|主机名|-1003|-1006/i.test(hint)) return '找不到接口主机，请检查域名和网络'
  if (/offline|not connected|connection (was )?lost|断开|-1005|-1009/i.test(hint)) return '网络未连接或已中断'
  return native ? '无法连接识别接口，请检查地址和手机网络' : '无法连接识别接口，请检查地址、网络和跨域设置'
}

async function requestBeanVision<T, Result>(
  connection: VisionConnection,
  resource: VisionResource,
  decode: (result: T) => Result,
  data?: object
): Promise<Result> {
  const url = beanVisionEndpoint(connection.endpoint, resource)
  const method = resource === 'models' ? 'GET' : 'POST'
  const timeout = resource === 'models' ? 15000 : 60000
  const apiKey = connection.apiKey.trim()
  const headers: Record<string, string> = {}
  if (data) headers['Content-Type'] = 'application/json'
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  const native = process.env.TARO_ENV === 'h5' && process.env.TARO_APP_API_MODE === 'local'
  const target = new URL(url)
  const startedAt = Date.now()
  const call: VisionCall = { startedAt, durationMs: 0, origin: target.origin, path: `${method} /${resource}`, outcome: '连接失败' }
  try {
    let status: number
    let result: T
    let responseHeaders: Record<string, unknown>
    if (native) {
      const { Capacitor, CapacitorHttp } = await import('@capacitor/core')
      const response = await CapacitorHttp.request({
        url, method, headers, data, disableRedirects: true,
        // iOS uses connectTimeout first as its URLSession request timeout.
        connectTimeout: Capacitor.getPlatform() === 'ios' ? timeout : 15000,
        readTimeout: timeout
      })
      status = response.status
      result = response.data
      responseHeaders = response.headers
    } else {
      const response = await Taro.request<T>({ url, method, header: headers, data, timeout })
      status = response.statusCode
      result = response.data
      responseHeaders = response.header
    }
    if (!Number.isInteger(status) || status === 0) throw new Error('没有收到 HTTP 响应')
    call.status = status
    const requestId = Object.entries(responseHeaders ?? {}).find(([name]) => name.toLowerCase() === 'x-request-id')?.[1]
    call.requestId = diagnosticId(requestId, apiKey)
    if (status < 200 || status >= 300) {
      call.outcome = '接口返回错误'
      const code = (result as { error?: { code?: unknown } } | undefined)?.error?.code
      call.code = diagnosticId(code, apiKey)
      if (status === 401 || status === 403) throw new Error('识别接口拒绝访问，请检查密钥和模型权限')
      if (status === 404 && resource === 'models') throw new Error('该接口未提供模型列表，可手动填写模型名')
      throw new Error(`识别接口请求失败（HTTP ${status}）`)
    }
    call.outcome = '返回内容无法使用'
    const decoded = decode(result)
    call.outcome = '成功'
    return decoded
  } catch (error) {
    if (call.status === undefined) {
      call.code = diagnosticId((error as { code?: unknown } | undefined)?.code, apiKey)
      call.detail = networkError(error, native)
    } else {
      call.detail = error instanceof Error ? error.message : '识别接口请求失败'
    }
    throw new Error(call.detail)
  } finally {
    call.durationMs = Date.now() - startedAt
    saveBeanVisionCall(resource, call)
  }
}

export async function listBeanVisionModels(connection: VisionConnection): Promise<string[]> {
  return requestBeanVision(connection, 'models', (result: { data?: { id?: unknown }[] }) => {
    if (!Array.isArray(result?.data)) throw new Error('接口返回的模型列表格式不正确，可手动填写模型名')
    const ids = result.data.flatMap(item => typeof item?.id === 'string' && item.id.trim() ? [item.id.trim()] : [])
    return [...new Set(ids)].sort((a, b) => a.localeCompare(b))
  })
}

export async function recognizeBeanCard(config: BeanVisionConfig, image: PickedImage) {
  const dataUri = image.path.startsWith('data:image/jpeg;base64,') ? image.path : await compressImageToDataUri(image.path, 1800)
  if (!/^data:image\/(?:jpeg|png|webp|gif);base64,/.test(dataUri)) throw new Error('请选择 JPG、PNG、WebP 或 GIF 图片')
  return requestBeanVision(config, 'chat/completions', (result: CompletionResponse) => {
    const text = result?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim()) throw new Error('识别接口没有返回豆卡文本，请确认模型支持图片')
    return parseBeanCard(text)
  }, {
    model: config.model,
    messages: [
      { role: 'system', content: BEAN_CARD_PROMPT },
      { role: 'user', content: [
        { type: 'text', text: '读取这张豆卡。' },
        { type: 'image_url', image_url: { url: dataUri } }
      ] }
    ]
  })
}
