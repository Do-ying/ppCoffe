import Taro from '@tarojs/taro'
import type { BrewImage } from '../domain/types'
import { api, isBrowserMode, isCloudMode, isLocalMode } from './index'
import { compressImageToDataUri, pickImages, readImageAsDataUri } from '../platform/image'

/** 草稿仅保存压缩后的预览，确认保存记录时才写入照片。 */
async function prepareBrewImage(filePath: string): Promise<BrewImage> {
  const url = isLocalMode && filePath.startsWith('data:image/jpeg;base64,')
    ? filePath : await compressImageToDataUri(filePath)
  const format = /^data:image\/(jpeg|png|webp|gif);base64,/.exec(url)
  if (!format) throw new Error('请选择 JPG、PNG、WebP 或 GIF 图片')
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const extension = format[1] === 'jpeg' ? 'jpg' : format[1]
  const padding = url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0
  const sizeBytes = Math.floor((url.length - format[0].length) * 3 / 4) - padding
  return { id, objectKey: `brew/${id}.${extension}`, url, sizeBytes }
}

export async function saveWithBrewPhotos<T>(drafts: BrewImage[], save: (images: BrewImage[]) => Promise<T>) {
  const uploaded: BrewImage[] = []
  try {
    for (const photo of drafts) {
      uploaded.push(await api.createUpload({
        filename: photo.objectKey, dataUri: photo.url, sizeBytes: photo.sizeBytes, purpose: 'brew'
      }))
    }
    return await save(uploaded)
  } catch (error) {
    await Promise.all(uploaded.map(photo => api.deleteUpload(photo.objectKey).catch(() => {})))
    throw error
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
  Taro.showLoading({ title: '正在读取照片', mask: true })
  try {
    for (const image of selected) uploaded.push(await prepareBrewImage(image.path))
    return uploaded
  } catch (error) {
    if (!uploaded.length) throw error
    void Taro.showToast({ title: `仅读取了 ${uploaded.length} 张照片`, icon: 'none' })
    return uploaded
  } finally {
    for (const image of selected) {
      if (image.path.startsWith('blob:')) URL.revokeObjectURL(image.path)
    }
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
