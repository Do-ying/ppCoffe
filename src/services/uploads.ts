import Taro from '@tarojs/taro'
import type { BrewImage } from '../domain/types'
import { api, isBrowserMode, isCloudMode, isLocalMode, isMockMode } from './index'
import { compressImageToDataUri, guessExtension, pickImages, readImageAsDataUri } from '../platform/image'

/**
 * 图片上传
 *
 * real  ：向后端申请 MinIO 预签名直传地址，前端 PUT 直传对象存储
 * mock  ：读取为 data URI 直接内联返回，保证无后端也能演示
 * cloud ：云服务未接登录，对象存储不可用 —— 客户端压缩后内联存进云数据库，
 *         记录里只留 objectKey，读取时按 objectKey 换 URL（见 services/cloud）
 */

export interface PresignResult {
  /** MinIO 对象键 */
  objectKey: string
  /** 预签名 PUT 地址 */
  uploadUrl: string
  /** 访问用的 URL（公开读或签名读） */
  publicUrl: string
  headers?: Record<string, string>
}

/** 上传一张冲煮记录附图 */
export async function uploadBrewImage(filePath: string, sizeBytes = 0): Promise<BrewImage> {
  const filename = `brew/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${guessExtension(
    filePath
  )}`

  if (isMockMode) {
    const dataUri = await readImageAsDataUri(filePath)
    return api.createUpload({ filename, dataUri, sizeBytes })
  }

  if (isCloudMode || isLocalMode || isBrowserMode) {
    const dataUri = isLocalMode && filePath.startsWith('data:image/jpeg;base64,')
      ? filePath : await compressImageToDataUri(filePath)
    return api.createUpload({ filename, dataUri, sizeBytes })
  }

  const presign = await api.presignUpload({ filename, contentType: 'image/jpeg', sizeBytes })

  await Taro.uploadFile({
    url: presign.uploadUrl,
    filePath,
    name: 'file',
    header: presign.headers || {},
    success: res => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw new Error(`上传失败（${res.statusCode}）`)
      }
    }
  })

  return {
    id: `img_${Date.now()}`,
    objectKey: presign.objectKey,
    url: presign.publicUrl,
    sizeBytes
  }
}

export const MAX_BREW_PHOTOS = 6

export async function selectBrewPhotos(alreadyAttached: number): Promise<BrewImage[]> {
  if (alreadyAttached >= MAX_BREW_PHOTOS) {
    void Taro.showToast({ title: `最多添加 ${MAX_BREW_PHOTOS} 张照片`, icon: 'none' })
    return []
  }
  const selected = await pickImages(MAX_BREW_PHOTOS - alreadyAttached)
  if (!selected.length) return []
  const uploaded: BrewImage[] = []
  Taro.showLoading({ title: '正在保存照片', mask: true })
  try {
    for (const image of selected) uploaded.push(await uploadBrewImage(image.path, image.size))
    return uploaded
  } catch (error) {
    if (!uploaded.length) throw error
    void Taro.showToast({ title: `仅保存了 ${uploaded.length} 张照片`, icon: 'none' })
    return uploaded
  } finally {
    Taro.hideLoading()
  }
}

/** 上传豆子或器具的封面图片。 */
export async function uploadCoverImage(
  purpose: 'bean' | 'equipment',
  filePath: string,
  sizeBytes = 0
): Promise<{ objectKey: string; url: string }> {
  const dataUri = isLocalMode && filePath.startsWith('data:image/jpeg;base64,')
    ? filePath
    : isCloudMode || isLocalMode || isBrowserMode
      ? await compressImageToDataUri(filePath)
      : await readImageAsDataUri(filePath)
  const format = /^data:image\/(jpeg|png|webp|gif);base64,/.exec(dataUri)?.[1]
  if (!format) throw new Error('请选择 JPG、PNG、WebP 或 GIF 图片')
  const extension = format === 'jpeg' ? 'jpg' : format
  const filename = `${purpose}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`
  const upload = await api.createUpload({ filename, dataUri, sizeBytes, purpose })
  return { objectKey: upload.objectKey, url: upload.url }
}
