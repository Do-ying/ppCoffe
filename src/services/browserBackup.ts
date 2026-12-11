import { validateFlavorCategories, upgradeFlavorColors } from '../domain/flavor'
import type { CoffeeData } from '../mock/db'
import { readBrowserData, replaceBrowserData } from './browser'

const format = 'ppcoffe-browser-v1'
const collections = ['beans', 'brews', 'roasts', 'equipment', 'restEvents', 'recipes', 'uploads'] as const
const imageData = /^data:image\/(?:jpeg|png|webp|gif);base64,/

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export async function downloadBrowserBackup() {
  const { data, photos } = await readBrowserData()
  const images = await Promise.all(photos.map(async photo => ({ key: photo.key, data: await dataUrl(photo.blob) })))
  const backup = new Blob([JSON.stringify({ format, data, images })], { type: 'application/json' })
  const url = URL.createObjectURL(backup)
  const link = document.createElement('a')
  link.href = url
  link.download = `ppCoffe-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function readBrowserBackup(file: File) {
  const backup = JSON.parse(await file.text())
  if (!backup?.data || (backup.format !== format && backup.version !== 1)) throw new Error('请选择 ppCoffe 的 JSON 备份')
  if (!collections.slice(0, 4).every(name => Array.isArray(backup.data[name]))) {
    throw new Error('备份缺少豆仓、冲煮、烘焙或器具数据')
  }
  const data = Object.fromEntries(collections.map(name => {
    const records = backup.data[name] ?? []
    if (!Array.isArray(records) || records.some(record => !record || typeof record.id !== 'string')) {
      throw new Error('备份中的记录格式有误')
    }
    return [name, records]
  })) as unknown as CoffeeData

  if (backup.data.flavorCategories !== undefined) {
    validateFlavorCategories(backup.data.flavorCategories)
    data.flavorCategories = upgradeFlavorColors(backup.data.flavorCategories)
  }

  const images = backup.format === format ? backup.images : []
  if (!Array.isArray(images) || images.some(image => typeof image?.key !== 'string' ||
    typeof image.data !== 'string' || !imageData.test(image.data))) throw new Error('备份中的照片格式有误')
  const photos = await Promise.all(images.map(async image => ({ key: image.key as string,
    blob: await fetch(image.data).then(response => response.blob()) })))
  const keys = new Set(photos.map(photo => `ppcoffe-file:${photo.key}`))
  const localData = JSON.parse(JSON.stringify(data, (key, value: unknown) => {
    if ((key === 'url' || key === 'imageUrl') && typeof value === 'string' && !keys.has(value)) return ''
    return value
  })) as CoffeeData
  return { data: localData, apply: () => replaceBrowserData(localData, photos) }
}
