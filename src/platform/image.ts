import Taro from '@tarojs/taro'

/**
 * 图片选择与读取（跨端）
 *
 * 小程序：wx.chooseMedia / chooseImage + FileSystemManager.readFile(base64)
 * H5    ：<input type="file"> → objectURL → fetch → FileReader
 */

export interface PickedImage {
  /** 临时文件引用（浏览器为 blob: URL，iOS 原生选图为 JPEG data URI） */
  path: string
  size: number
}

/** 选择图片（最多 count 张） */
export async function pickImages(count = 9): Promise<PickedImage[]> {
  if (process.env.TARO_ENV === 'h5' && process.env.TARO_APP_API_MODE === 'local') {
    const { nativeStore } = await import('./nativeStore')
    const { images } = await nativeStore.pickPhotos({ limit: count })
    return images
  }

  if (process.env.TARO_ENV === 'h5') {
    return new Promise(resolve => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.multiple = count > 1
      input.oncancel = () => {
        input.remove()
        resolve([])
      }
      input.onchange = () => {
        const files = Array.from(input.files || []).slice(0, count)
        input.remove()
        resolve(
          files.map(f => ({
            path: URL.createObjectURL(f),
            size: f.size
          }))
        )
      }
      input.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0;pointer-events:none'
      document.body.appendChild(input)
      input.click()
    })
  }

  const res = await Taro.chooseImage({ count, sizeType: ['compressed'], sourceType: ['album', 'camera'] })
  const paths = res.tempFilePaths || []
  const sizes = (res.tempFiles || []).map((f: any) => f.size ?? 0)
  return paths.map((path, i) => ({ path, size: sizes[i] ?? 0 }))
}

/**
 * 读取图片为 data URI
 * 供 Mock 模式直接内联展示（真实模式走 MinIO 直传，不需要这一步）
 */
export async function readImageAsDataUri(path: string): Promise<string> {
  if (process.env.TARO_ENV === 'h5') {
    const blob = await fetch(path).then(r => r.blob())
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('读取图片失败'))
      reader.readAsDataURL(blob)
    })
  }

  const manager = Taro.getFileSystemManager()
  const res = (await manager.readFile({
    filePath: path,
    encoding: 'base64'
  })) as unknown as { data: string }
  const format = guessExtension(path)
  return `data:image/${format === 'jpg' ? 'jpeg' : format};base64,${res.data}`
}

/** 猜测扩展名 */
export function guessExtension(path: string): string {
  const m = /\.([a-zA-Z0-9]+)(?:\?|$)/.exec(path)
  return m ? m[1].toLowerCase() : 'jpg'
}

/**
 * 读取图片并压到合理体积后返回 data URI（H5）。
 *
 * 云端没有对象存储可用时（未接登录），图片随记录一起落库，
 * 必须在客户端先压：手机直出照片动辄 3–5MB，base64 进库既慢又占空间。
 * 长边压到 maxEdge、JPEG 质量 quality，通常 100–250KB。
 *
 * 小程序端没有 Canvas DOM，直接原样读取（走 real 后端时不需要压缩）。
 */
export async function compressImageToDataUri(
  path: string,
  maxEdge = 1280,
  quality = 0.82
): Promise<string> {
  if (process.env.TARO_ENV !== 'h5') return readImageAsDataUri(path)

  const blob = await fetch(path).then(r => r.blob())
  const objectUrl = URL.createObjectURL(blob)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('读取图片失败'))
      el.src = objectUrl
    })
    const scale = Math.min(1, maxEdge / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return readImageAsDataUri(path)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', quality)
  } catch {
    // 压缩失败就退回原图，不让上传整体失败
    return readImageAsDataUri(path)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
