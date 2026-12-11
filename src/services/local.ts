import { Capacitor } from '@capacitor/core'
import { FLAVOR_CATEGORIES, upgradeFlavorColors } from '../domain/flavor'
import { createCoffeeTransport, type CoffeeData } from '../mock/db'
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

async function request<T>(options: RequestOptions): Promise<T> {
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

  const write = options.method !== undefined && options.method !== 'GET'
    && options.url !== '/brews/derive-curve' && options.url !== '/brews/compare'
  const data = write ? mapImageUrls(current, fileUrlPrefix, FILE_PREFIX) : current
  const transport = createCoffeeTransport(data, prefix => {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    const id = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
    return `${prefix}_${id}`
  })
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
    await store.deleteImage({ key: options.params.objectKey }).catch(() => {})
  }
  return mapImageUrls(result, FILE_PREFIX, fileUrlPrefix)
}

export const localTransport: Transport = {
  request<T>(options: RequestOptions): Promise<T> {
    const result = queue.then(() => request<T>(options))
    queue = result.then(() => {}, () => {})
    return result
  }
}
