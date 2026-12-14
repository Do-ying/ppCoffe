import { Capacitor } from '@capacitor/core'
import { FLAVOR_CATEGORIES, upgradeFlavorColors } from '../domain/flavor'
import { createCoffeeTransport, referencedPhotos, type CoffeeData } from '../mock/db'
import { nativeStore as store } from '../platform/nativeStore'
import type { RequestOptions, Transport } from './http'

const FILE_PREFIX = 'ppcoffe-file:'
let current: CoffeeData | undefined
let fileUrlPrefix = ''
let queue = Promise.resolve()

function mapImageUrls<T>(value: T, from: string, to: string): T {
  return JSON.parse(JSON.stringify(value, (key, field: unknown) => {
    if ((key === 'url' || key === 'imageUrl') && typeof field === 'string' && field.startsWith(from)) {
      return to + field.slice(from.length)
    }
    return field
  })) as T
}

function enqueue<T>(run: () => Promise<T>) {
  const result = queue.then(run)
  queue = result.then(() => {}, () => {})
  return result
}

function randomId(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return prefix + '_' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function load() {
  if (!current) {
    const { snapshot, imageDirectory } = await store.load()
    fileUrlPrefix = Capacitor.convertFileSrc(imageDirectory)
    current = JSON.parse(snapshot) as CoffeeData
    current.recipes ??= []
    const categories = upgradeFlavorColors(current.flavorCategories?.length ? current.flavorCategories : FLAVOR_CATEGORIES)
    if (JSON.stringify(current.flavorCategories) !== JSON.stringify(categories)) {
      current.flavorCategories = categories
      await store.save({ snapshot: JSON.stringify(current) })
    }
  }

  return current
}

async function request<T>(options: RequestOptions): Promise<T> {
  const snapshot = await load()
  const write = options.method !== undefined && options.method !== 'GET'
    && options.url !== '/brews/derive-curve' && options.url !== '/brews/compare'
  const data = write ? mapImageUrls(snapshot, fileUrlPrefix, FILE_PREFIX) : snapshot
  const removed: string[] = []
  const transport = createCoffeeTransport(data, randomId, removed)
  const body = options.data == null ? undefined : mapImageUrls(options.data, fileUrlPrefix, FILE_PREFIX)
  let newImage: string | undefined
  let localOptions = { ...options, data: body }

  if (options.url === '/uploads' && options.method === 'POST') {
    const image = body as { filename: string; dataUri: string }
    const { sizeBytes } = await store.writeImage({ key: image.filename, dataUri: image.dataUri })
    newImage = image.filename
    localOptions = { ...options, data: { ...image, dataUri: FILE_PREFIX + newImage, sizeBytes } }
  }

  let result: T
  try {
    result = await transport.request<T>(localOptions)
    if (write) {
      await store.save({ snapshot: JSON.stringify(data) })
      current = data
    }
  } catch (error) {
    if (newImage) await store.deleteImage({ key: newImage }).catch(() => {})
    throw error
  }

  if (options.url === '/uploads' && options.method === 'DELETE' && typeof options.params?.objectKey === 'string') {
    removed.push(options.params.objectKey)
  }
  for (const key of removed) await store.deleteImage({ key }).catch(() => {})
  return mapImageUrls(result, FILE_PREFIX, fileUrlPrefix)
}

export const localTransport: Transport = {
  request<T>(options: RequestOptions): Promise<T> {
    return enqueue(() => request<T>(options))
  }
}

export function readLocalData() {
  return enqueue(async () => {
    const data = await load()
    const images: { key: string; data: string }[] = []
    for (const key of referencedPhotos(data)) {
      const { base64 } = await store.readImage({ key })
      const type = base64.startsWith('iVBOR') ? 'png' : base64.startsWith('R0lG') ? 'gif'
        : base64.startsWith('UklG') ? 'webp' : 'jpeg'
      images.push({ key, data: `data:image/${type};base64,${base64}` })
    }
    return { data, images }
  })
}

export function replaceLocalData(data: CoffeeData, images: { key: string; data: string }[]) {
  return enqueue(async () => {
    const previous = await load()
    const keys = new Map<string, string>()
    try {
      // 用新文件名暂存图片。SQLite 提交前，旧快照和旧文件始终可以一起使用。
      for (const image of images) {
        const [folder] = image.key.split('/')
        const ext = image.data.slice(11, image.data.indexOf(';')).replace('jpeg', 'jpg')
        const key = `${folder}/${randomId('restore')}.${ext}`
        await store.writeImage({ key, dataUri: image.data })
        keys.set(image.key, key)
      }
      const snapshot = JSON.stringify({ ...data, flavorCategories: data.flavorCategories ?? FLAVOR_CATEGORIES },
        (field, value) => {
          if (typeof value !== 'string') return value
          if (field === 'url' || field === 'imageUrl') {
            return value.startsWith(FILE_PREFIX) ? FILE_PREFIX + keys.get(value.slice(FILE_PREFIX.length)) : value
          }
          return ['imageKey', 'sourceFileKey', 'objectKey'].includes(field) ? keys.get(value) ?? value : value
        })
      const restored = JSON.parse(snapshot) as CoffeeData
      await store.save({ snapshot })
      current = restored
    } catch (error) {
      for (const key of keys.values()) await store.deleteImage({ key }).catch(() => {})
      throw error
    }
    for (const item of previous.uploads) await store.deleteImage({ key: item.objectKey }).catch(() => {})
  })
}

// 限制单次原生桥接的消息大小，避免把照片全集一次传给系统文件选择器。
export async function exportLocalBackup(json: string) {
  for (let start = 0; start < json.length;) {
    let end = Math.min(start + 512 * 1024, json.length)
    const last = json.charCodeAt(end - 1)
    if (end < json.length && last >= 0xd800 && last <= 0xdbff) end--
    await store.exportBackup({ chunk: json.slice(start, end), first: !start, last: end === json.length })
    start = end
  }
}
