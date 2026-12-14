import { FLAVOR_CATEGORIES, validateFlavorCategories, upgradeFlavorColors } from '../domain/flavor'
import { validPeakWindow, type PeakWindow } from '../domain/rest'
import { referencedPhotos, type CoffeeData } from '../mock/db'
import { readBrowserData, replaceBrowserData } from './browser'

// 两种本地存储沿用网页 v1 格式，旧备份可不含偏好设置。
export interface BackupSettings {
  theme: string
  roasting: boolean
  quickMethods: string[]
  peakWindows: { defaultWindow: PeakWindow; beanWindows: Record<string, PeakWindow> }
}

function validateSettings(settings: BackupSettings) {
  const peaks = settings?.peakWindows
  if (!['auto', 'light', 'dark'].includes(settings?.theme) || typeof settings.roasting !== 'boolean' ||
      !Array.isArray(settings.quickMethods) || settings.quickMethods.some(id => typeof id !== 'string') ||
      !validPeakWindow(peaks?.defaultWindow) || !peaks.beanWindows || typeof peaks.beanWindows !== 'object' ||
      Array.isArray(peaks.beanWindows) || !Object.values(peaks.beanWindows).every(validPeakWindow)) {
    throw new Error('备份中的偏好或赏味期设置有误')
  }
}

const native = process.env.TARO_APP_API_MODE === 'local'
const format = 'ppcoffe-browser-v1'
const collections = ['beans', 'brews', 'roasts', 'equipment', 'restEvents', 'recipes', 'uploads'] as const
const imageData = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function browserSnapshot() {
  const { data, photos } = await readBrowserData()
  const refs = referencedPhotos(data)
  const images = await Promise.all(photos.filter(p => refs.has(p.key))
    .map(async photo => ({ key: photo.key, data: await dataUrl(photo.blob) })))
  if (refs.size !== images.length) throw new Error('部分照片缺失，无法生成完整备份')
  return { data, images }
}

export async function downloadBackup(settings: BackupSettings) {
  validateSettings(settings)
  const local = native ? await import('./local') : null
  const { data, images } = local ? await local.readLocalData() : await browserSnapshot()
  const keys = new Set(images.map(image => image.key))
  const records = { ...data, uploads: data.uploads.filter(item => keys.has(item.objectKey)) }
  const json = JSON.stringify({ format, data: records, images, settings })
  if (local) return local.exportLocalBackup(json)
  const backup = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(backup)
  const link = document.createElement('a')
  link.href = url
  link.download = `ppCoffe-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function validateRecords(data: CoffeeData) {
  const beans = new Map(data.beans.map(bean => [bean.id, bean]))
  const roasts = new Map(data.roasts.map(roast => [roast.id, roast]))
  for (const bean of data.beans) {
    if (typeof bean.name !== 'string' || !bean.name.trim() || !bean.origin || typeof bean.origin !== 'object' ||
        (bean.kind != null && !['green', 'purchased_roasted'].includes(bean.kind)) ||
        !Number.isFinite(bean.weightGrams) || bean.weightGrams < 0 ||
        [bean.remainingGrams, bean.stockBaseGrams].some(n => n != null && (!Number.isFinite(n) || n < 0))) {
      throw new Error('备份中的豆子资料或库存有误')
    }
  }
  for (const roast of data.roasts) {
    if (!beans.has(roast.beanId)) throw new Error('备份中的炉次找不到所属豆子')
    if (!Array.isArray(roast.events) || !Number.isFinite(Date.parse(roast.roastDate)) ||
        (roast.peakWindow != null && !validPeakWindow(roast.peakWindow)) ||
        (roast.completed && !(Number.isFinite(roast.outGrams) && Number.isFinite(roast.greenGrams) &&
          roast.outGrams > 0 && roast.outGrams <= roast.greenGrams))) throw new Error('备份中的炉次资料有误')
  }
  for (const record of [...data.brews, ...data.restEvents]) {
    if (!beans.has(record.beanId)) throw new Error('冲煮或养豆记录找不到所属豆子')
    // 旧记录可能没有炉次编号。已有的关联必须指向同一支豆子。
    if (record.roastBatchId != null && roasts.get(record.roastBatchId)?.beanId !== record.beanId) {
      throw new Error('冲煮或养豆记录关联的炉次不存在或不属于该豆子')
    }
  }
  for (const brew of data.brews) {
    if (brew.stockTracked && beans.get(brew.beanId)?.kind === 'green' &&
        (!brew.roastBatchId || !roasts.get(brew.roastBatchId)?.completed)) {
      throw new Error('已扣库存的生豆冲煮缺少已完成的炉次')
    }
    if (!brew.method || !Number.isFinite(Date.parse(brew.brewDate)) || !brew.flavor || typeof brew.flavor !== 'object' ||
        !Array.isArray(brew.curve?.points) || !Number.isFinite(brew.params?.doseGrams) || brew.params.doseGrams <= 0 ||
        (brew.stockTracked != null && typeof brew.stockTracked !== 'boolean') ||
        (brew.images != null && !Array.isArray(brew.images))) throw new Error('备份中的冲煮记录有误')
  }
  if (data.equipment.some(e => !e.name || !e.type) ||
      data.recipes?.some(r => !r.name || !r.method || !r.params || !Array.isArray(r.steps)) ||
      data.restEvents.some(e => !e.type || !Number.isFinite(Date.parse(e.occurredAt)))) {
    throw new Error('备份中的器具、方案或养豆记录有误')
  }
  if (!beans.size && !data.equipment.length && !data.recipes?.length &&
      (!data.flavorCategories || JSON.stringify(data.flavorCategories) === JSON.stringify(FLAVOR_CATEGORIES))) {
    throw new Error('备份没有可恢复的记录，已取消替换')
  }
}

export async function readBackup(file: File) {
  let json
  try {
    json = JSON.parse(await file.text())
  } catch {
    throw new Error('无法读取备份，请检查 JSON 文件是否完整')
  }
  const backup = json?.ok === true ? json.data : json
  const browser = backup?.format === format
  if (!backup?.data || (!browser && (backup.format != null || backup.version !== 1))) throw new Error('请选择 ppCoffe 的 JSON 备份')
  if (!collections.slice(0, 4).every(name => Array.isArray(backup.data[name]))) {
    throw new Error('备份缺少豆仓、冲煮、烘焙或器具数据')
  }
  const data = Object.fromEntries(collections.map(name => {
    const records = backup.data[name] === undefined ? [] : backup.data[name]
    if (!Array.isArray(records) || records.some(record => typeof record?.id !== 'string' || !record.id.trim())) {
      throw new Error('备份中的记录格式有误')
    }
    if (new Set(records.map(record => record.id)).size !== records.length) throw new Error('备份中存在重复的记录编号')
    return [name, records]
  })) as unknown as CoffeeData

  if (backup.data.flavorCategories !== undefined) {
    validateFlavorCategories(backup.data.flavorCategories)
    data.flavorCategories = upgradeFlavorColors(backup.data.flavorCategories)
  }

  validateRecords(data)
  const settings: BackupSettings | undefined = browser ? backup.settings : undefined
  if (settings !== undefined) validateSettings(settings)
  const images: { key: string; data: string }[] = browser ? backup.images : []
  if (!Array.isArray(images) || images.some(image => typeof image?.key !== 'string' ||
    !/^(bean|brew|equipment)\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(image.key) ||
    typeof image.data !== 'string' || !imageData.test(image.data))) throw new Error('备份中的照片格式有误')
  const keys = new Set(images.map(image => `ppcoffe-file:${image.key}`))
  if (keys.size !== images.length) throw new Error('备份中存在重复的照片编号')
  if (browser) {
    const uploadKeys = new Set(data.uploads.map(upload => upload.objectKey))
    if (uploadKeys.size !== data.uploads.length) throw new Error('备份中存在重复的照片引用')
    if (data.beans.some(bean => bean.sourceFileKey && !uploadKeys.has(bean.sourceFileKey) && !bean.imageUrl)) {
      throw new Error('备份缺少关联照片的封面记录')
    }
    const references = referencedPhotos(data)
    if ([...references].some(key => !keys.has('ppcoffe-file:' + key))) throw new Error('备份缺少关联照片')
    data.uploads = data.uploads.filter(item => references.has(item.objectKey))
  } else {
    // 服务端导出只含远程引用，不能将其当作本机照片再导出。
    data.beans.forEach(bean => { delete bean.sourceFileKey })
    data.equipment.forEach(item => { delete item.imageKey })
    data.brews.forEach(brew => { delete brew.images })
  }
  const localData = JSON.parse(JSON.stringify(data, (key, value: unknown) => {
    if ((key === 'url' || key === 'imageUrl') && typeof value === 'string' && !keys.has(value)) {
      if (value.startsWith('ppcoffe-file:')) throw new Error('备份缺少关联照片')
      return ''
    }
    return value
  })) as CoffeeData
  const refs = referencedPhotos(localData)
  const attached = images.filter(image => refs.has(image.key))
  const apply = async () => {
    if (native) return (await import('./local')).replaceLocalData(localData, attached)
    const photos = await Promise.all(attached.map(async image => {
      const blob = await fetch(image.data).then(response => response.blob())
      if (!blob.size) throw new Error('备份中有空照片')
      return { key: image.key, blob }
    }))
    return replaceBrowserData(localData, photos)
  }
  return { data: localData, settings, photoCount: attached.length, apply }
}
