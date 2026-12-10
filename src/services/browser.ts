import { FLAVOR_CATEGORIES } from '../domain/flavor'
import { createCoffeeHandler, type CoffeeData } from '../mock/db'
import type { RequestOptions, Transport } from './http'

const filePrefix = 'ppcoffe-file:'
const urls = new Map<string, string>()
const keys = new Map<string, string>()
let connection: Promise<IDBDatabase> | undefined

interface Photo {
  key: string
  blob: Blob
}

const empty = (): CoffeeData => ({ beans: [], brews: [], roasts: [], equipment: [], restEvents: [], recipes: [], uploads: [] })

function nextId(prefix: string) {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
  return `${prefix}_${random}`
}

function openDatabase() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open('ppcoffe-browser', 2)
    opening.onupgradeneeded = () => {
      if (!opening.result.objectStoreNames.contains('records')) opening.result.createObjectStore('records')
      if (!opening.result.objectStoreNames.contains('photos')) opening.result.createObjectStore('photos', { keyPath: 'key' })
      const flavors = opening.result.createObjectStore('flavorCategories', { keyPath: 'id' })
      FLAVOR_CATEGORIES.forEach(category => flavors.put(category))
    }
    opening.onsuccess = () => {
      opening.result.onversionchange = () => { opening.result.close(); connection = undefined }
      resolve(opening.result)
    }
    opening.onerror = () => reject(opening.error)
    opening.onblocked = () => reject(new Error('请关闭其他 ppCoffe 页面后重试'))
  }).catch(error => { connection = undefined; throw error })
  return connection
}

async function transaction<T>(write: boolean, run: (tx: IDBTransaction, done: (value: T) => void, fail: (error: unknown) => void) => void): Promise<T> {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(['records', 'photos', 'flavorCategories'], write ? 'readwrite' : 'readonly')
    let value: T
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error ?? new Error('无法保存到浏览器'))
    run(tx, result => { value = result }, error => { reject(error); tx.abort() })
  })
}

function mapUrls<T>(value: T, map: (url: string) => string): T {
  if (value == null) return value
  return JSON.parse(JSON.stringify(value, (key, field: unknown) =>
    typeof field === 'string' && (key === 'url' || key === 'imageUrl') ? map(field) : field)) as T
}

function releaseUrl(key: string) {
  const url = urls.get(key)
  if (!url) return
  URL.revokeObjectURL(url)
  urls.delete(key)
  keys.delete(url)
}

function photoUrl(photo: Photo) {
  const existing = urls.get(photo.key)
  if (existing) return existing
  const url = URL.createObjectURL(photo.blob)
  urls.set(photo.key, url)
  keys.set(url, photo.key)
  return url
}

export const browserTransport: Transport = {
  async request<T>(options: RequestOptions): Promise<T> {
    const write = options.method != null && options.method !== 'GET' &&
      options.url !== '/brews/derive-curve' && options.url !== '/brews/compare'
    const upload = options.url === '/uploads' && options.method === 'POST'
      ? options.data as { filename: string; dataUri: string } : undefined
    const blob = upload ? await fetch(upload.dataUri).then(response => response.blob()) : undefined
    const removed = options.url === '/uploads' && options.method === 'DELETE' && typeof options.params?.objectKey === 'string'
      ? options.params.objectKey : undefined

    const result = await transaction<T>(write, (tx, done, fail) => {
      const records = tx.objectStore('records')
      const photos = tx.objectStore('photos')
      const flavors = tx.objectStore('flavorCategories').getAll()
      const stored = records.get('snapshot')
      stored.onsuccess = () => {
        try {
          const snapshot: CoffeeData = stored.result ?? empty()
          snapshot.flavorCategories = flavors.result ?? FLAVOR_CATEGORIES
          const data = upload && blob ? { ...upload, dataUri: filePrefix + upload.filename, sizeBytes: blob.size }
            : mapUrls(options.data, url => keys.has(url) ? filePrefix + keys.get(url) : url)
          const response = createCoffeeHandler(snapshot, nextId)
            .request<T>({ ...options, data })
          if (upload && blob) photos.put({ key: upload.filename, blob })
          if (removed) photos.delete(removed)
          if (write) records.put(snapshot, 'snapshot')

          const photoKeys = new Set<string>()
          mapUrls(response, url => {
            if (url.startsWith(filePrefix)) photoKeys.add(url.slice(filePrefix.length))
            return url
          })
          const byKey = new Map<string, Photo>()
          let pending = photoKeys.size
          if (!pending) done(response)
          for (const key of photoKeys) {
            const request = photos.get(key)
            request.onsuccess = () => {
              if (request.result) byKey.set(key, request.result)
              if (--pending === 0) done(mapUrls(response, url => {
                if (!url.startsWith(filePrefix)) return url
                const photo = byKey.get(url.slice(filePrefix.length))
                return photo ? photoUrl(photo) : ''
              }))
            }
          }
        } catch (error) {
          fail(error)
        }
      }
    })
    if (removed) releaseUrl(removed)
    return result
  }
}

export function readBrowserData() {
  return transaction<{ data: CoffeeData; photos: Photo[] }>(false, (tx, done) => {
    const records = tx.objectStore('records').get('snapshot')
    const photos = tx.objectStore('photos').getAll()
    photos.onsuccess = () => done({ data: records.result ?? empty(), photos: photos.result })
  })
}

export async function replaceBrowserData(data: CoffeeData, photos: Photo[]) {
  await transaction<void>(true, (tx, done) => {
    tx.objectStore('records').put(data, 'snapshot')
    const store = tx.objectStore('photos')
    store.clear()
    photos.forEach(photo => store.put(photo))
    done()
  })
  for (const key of urls.keys()) releaseUrl(key)
}
