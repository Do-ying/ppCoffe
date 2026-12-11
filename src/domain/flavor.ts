import { FLAVOR_PALETTE, isFlavorColor, mixFlavorColors, recommendFlavorColor, resolveFlavorColor } from './flavorColor'
import flavorNotes from './flavor-notes.json'
import type { FlavorAxes, FlavorDefect, TempStage } from './types'

/**
 * SCA 风味轮（2016 版，与 World Coffee Research 感官词典对应）
 * 三层结构：9 大类 → 子类 → 具体描述词。
 * 这里只保留精品咖啡记录中真正会用到的描述词，保持录入负担可控。
 */

export interface FlavorSubcategory {
  color?: string
  colorMode?: 'fixed' | 'inherit'
  description?: string
  labelEn?: string
  id: string
  label: string
  descriptors: { id: string; label: string; labelEn?: string; description?: string; color?: string; colorMode?: 'fixed' | 'inherit' }[]
}

export interface FlavorCategory {
  colorMode?: 'fixed' | 'inherit'
  description?: string
  labelEn?: string
  id: string
  label: string
  color: string
  subcategories: FlavorSubcategory[]
}

const DEFAULT_FLAVOR_CATEGORIES: FlavorCategory[] = [
  {
    id: 'floral',
    label: '花香',
    color: '#CD79A5',
    subcategories: [
      {
        id: 'floral_light',
        label: '轻柔花香',
        descriptors: [
          { id: 'jasmine', label: '茉莉' },
          { id: 'rose', label: '玫瑰' },
          { id: 'chamomile', label: '洋甘菊' }
        ]
      },
      {
        id: 'floral_intense',
        label: '浓烈花香',
        descriptors: [
          { id: 'lavender', label: '薰衣草' },
          { id: 'honeysuckle', label: '忍冬' },
          { id: 'jasmine_heavy', label: '栀子花' }
        ]
      }
    ]
  },
  {
    id: 'fruity',
    label: '果香',
    color: '#DF8050',
    subcategories: [
      {
        id: 'berry',
        label: '浆果',
        descriptors: [
          { id: 'blueberry', label: '蓝莓' },
          { id: 'raspberry', label: '树莓' },
          { id: 'strawberry', label: '草莓' },
          { id: 'blackberry', label: '黑莓' }
        ]
      },
      {
        id: 'citrus',
        label: '柑橘',
        descriptors: [
          { id: 'lemon', label: '柠檬' },
          { id: 'orange', label: '甜橙' },
          { id: 'mandarin', label: '砂糖橘' },
          { id: 'wogan', label: '沃柑' },
          { id: 'bergamot', label: '佛手柑' },
          { id: 'lime', label: '青柠' }
        ]
      },
      {
        id: 'stone_fruit',
        label: '核果',
        descriptors: [
          { id: 'peach', label: '桃子' },
          { id: 'apricot', label: '杏' },
          { id: 'plum', label: '李子' }
        ]
      },
      {
        id: 'tropical',
        label: '热带水果',
        descriptors: [
          { id: 'mango', label: '芒果' },
          { id: 'passionfruit', label: '百香果' },
          { id: 'pineapple', label: '菠萝' }
        ]
      }
    ]
  },
  {
    id: 'sour_fermented',
    label: '酸 · 发酵',
    color: '#BD9B4B',
    subcategories: [
      {
        id: 'fermented',
        label: '发酵感',
        descriptors: [
          { id: 'wine', label: '酒感' },
          { id: 'vinegar', label: '醋感' },
          { id: 'kombucha', label: '康普茶' }
        ]
      },
      {
        id: 'sour',
        label: '酸涩（欠萃）',
        descriptors: [
          { id: 'sour_sharp', label: '尖酸' },
          { id: 'sour_acetous', label: '醋酸感' }
        ]
      }
    ]
  },
  {
    id: 'green_vegetal',
    label: '绿 · 植物',
    color: '#789B7B',
    subcategories: [
      {
        id: 'green',
        label: '植物感',
        descriptors: [
          { id: 'green_tea', label: '绿茶' },
          { id: 'herbal', label: '草本' },
          { id: 'vegetal', label: '青草' }
        ]
      }
    ]
  },
  {
    id: 'other',
    label: '其他',
    color: '#82A2B2',
    subcategories: [
      {
        id: 'distinct',
        label: '独特风味',
        descriptors: [
          { id: 'earthy', label: '土壤' },
          { id: 'woody', label: '木质' },
          { id: 'papery', label: '纸板味' },
          { id: 'moldy', label: '霉味' }
        ]
      }
    ]
  },
  {
    id: 'roasted',
    label: '烘烤',
    color: '#AC816E',
    subcategories: [
      {
        id: 'roast_basic',
        label: '烘烤调',
        descriptors: [
          { id: 'toast', label: '吐司' },
          { id: 'toasted', label: '烘烤坚果' },
          { id: 'cereal', label: '谷物' }
        ]
      },
      {
        id: 'roast_deep',
        label: '深度烘烤',
        descriptors: [
          { id: 'smoky', label: '烟熏' },
          { id: 'burnt', label: '焦糊' },
          { id: 'pipe_tobacco', label: '烟斗烟草' }
        ]
      }
    ]
  },
  {
    id: 'spices',
    label: '香料',
    color: '#BC8B57',
    subcategories: [
      {
        id: 'spice_warm',
        label: '温暖香料',
        descriptors: [
          { id: 'cinnamon', label: '肉桂' },
          { id: 'clove', label: '丁香' },
          { id: 'cardamom', label: '豆蔻' },
          { id: 'nutmeg', label: '肉豆蔻' }
        ]
      },
      {
        id: 'spice_pungent',
        label: '辛香',
        descriptors: [
          { id: 'pepper', label: '胡椒' },
          { id: 'anise', label: '茴香' }
        ]
      }
    ]
  },
  {
    id: 'nutty_cocoa',
    label: '坚果 · 可可',
    color: '#B39977',
    subcategories: [
      {
        id: 'nutty',
        label: '坚果',
        descriptors: [
          { id: 'almond', label: '杏仁' },
          { id: 'hazelnut', label: '榛果' },
          { id: 'peanut', label: '花生' }
        ]
      },
      {
        id: 'cocoa',
        label: '可可',
        descriptors: [
          { id: 'chocolate', label: '巧克力' },
          { id: 'cocoa_powder', label: '可可粉' },
          { id: 'caramel', label: '焦糖' }
        ]
      }
    ]
  },
  {
    id: 'sweet',
    label: '甜',
    color: '#D0AC59',
    subcategories: [
      {
        id: 'sweet_basic',
        label: '糖类',
        descriptors: [
          { id: 'honey', label: '蜂蜜' },
          { id: 'maple', label: '枫糖' },
          { id: 'brown_sugar', label: '红糖' },
          { id: 'molasses', label: '糖蜜' },
          { id: 'vanilla', label: '香草' }
        ]
      }
    ]
  }
]

/** 升级旧默认配色，保留自定义颜色、分类与主动选择的继承关系。 */
export function upgradeFlavorColors(categories: FlavorCategory[]): FlavorCategory[] {
  const fixed = <T extends { id: string; label: string; color?: string; colorMode?: 'fixed' | 'inherit' }>(node: T, parent?: string): T =>
    node.colorMode === 'inherit' && parent ? { ...node, color: undefined } : { ...node, color: resolveFlavorColor(node, parent), colorMode: 'fixed' }
  return categories.map(category => {
    const legacy = (FLAVOR_PALETTE.legacy as Record<string, string[]>)[category.id] ?? []
    const color = !category.colorMode && legacy.some(value => value.toLowerCase() === category.color.toLowerCase())
      ? (FLAVOR_PALETTE.category as Record<string, string>)[category.id] : category.color
    const cat = fixed({ ...category, color })
    return { ...cat, subcategories: category.subcategories.map(group => {
      const sub = fixed(group, cat.color)
      const parentColor = resolveFlavorColor(sub, cat.color)
      return { ...sub, descriptors: group.descriptors.map(note => fixed(note, parentColor)) }
    }) }
  })
}
export const FLAVOR_CATEGORIES = upgradeFlavorColors(DEFAULT_FLAVOR_CATEGORIES)

/** 缺陷清单（SCA 104-2024 缺陷项，简化到常用几条） */
export const FLAVOR_DEFECTS: FlavorDefect[] = [
  { id: 'papery', label: '纸板味', severity: 1 },
  { id: 'moldy', label: '霉味', severity: 2 },
  { id: 'phenolic', label: '酚类', severity: 2 },
  { id: 'fermented_boozy', label: '过发酵酒味', severity: 2 },
  { id: 'rubbery', label: '橡胶味', severity: 2 },
  { id: 'grassy', label: '生青味', severity: 1 },
  { id: 'quakery', label: '发酵粉味', severity: 1 }
]

export const TEMP_STAGE_LABELS: Record<TempStage, string> = {
  hot: '热（约 80℃+）',
  warm: '温（70-75℃ · 最佳表达）',
  cool: '凉（室温）'
}

/** 风味词扁平索引：id -> { label, category } */
export const DESCRIPTOR_INDEX: Record<string, { label: string; category: string }> = (() => {
  const map: Record<string, { label: string; category: string }> = {}
  FLAVOR_CATEGORIES.forEach(c => {
    c.subcategories.forEach(s => {
      s.descriptors.forEach(d => {
        map[d.id] = { label: d.label, category: c.id }
      })
    })
  })
  return map
})()

/** 按方式推荐的类别过滤词库 */
export function descriptorsForCategories(categories: string[], catalog = FLAVOR_CATEGORIES) {
  const allow = new Set(categories)
  const out: { id: string; label: string; category: string; categoryLabel: string }[] = []
  catalog.filter(c => allow.has(c.id)).forEach(c => {
    c.subcategories.forEach(s => {
      s.descriptors.forEach(d => {
        out.push({ id: d.id, label: d.label, category: c.id, categoryLabel: c.label })
      })
    })
  })
  return out
}

/** 中性风味画像 */
export function neutralFlavor(): FlavorAxes {
  return { acidity: 5, sweetness: 5, body: 5, flavor: 5, aftertaste: 5, balance: 5 }
}

/** 计算两套六轴的平均差值（实测 - 基线） */
export function axesDelta(actual: FlavorAxes, baseline: FlavorAxes): FlavorAxes {
  return {
    acidity: actual.acidity - baseline.acidity,
    sweetness: actual.sweetness - baseline.sweetness,
    body: actual.body - baseline.body,
    flavor: actual.flavor - baseline.flavor,
    aftertaste: actual.aftertaste - baseline.aftertaste,
    balance: actual.balance - baseline.balance
  }
}

/** 吻合度 0-100：基线与实测的接近程度 */
export function matchScore(actual: FlavorAxes, baseline: FlavorAxes): number {
  const keys = Object.keys(baseline) as (keyof FlavorAxes)[]
  let diff = 0
  keys.forEach(k => {
    diff += Math.abs(actual[k] - baseline[k])
  })
  // 平均每轴差 0 分 = 100 分，每轴差 5 分 ≈ 0 分
  const avg = diff / keys.length
  return Math.max(0, Math.min(100, Math.round(100 - avg * 20)))
}

/** 从豆卡的原文中匹配明确出现的风味词。 */
export function matchFlavorText(text: string, categories = FLAVOR_CATEGORIES): (FlavorChoice & { categoryLabel: string })[] {
  const normalized = text.toLowerCase()
  const aliases: Record<string, string[]> = {
    orange: ['橙子', '甜橙', 'orange'], mandarin: ['砂糖橘', '砂糖柑', '沙糖柑', 'mandarin'],
    wogan: ['沃柑'], lemon: ['柠檬', 'lemon'], jasmine: ['茉莉', '茉莉花', 'jasmine'],
    rose: ['玫瑰', 'rose'], blueberry: ['蓝莓', 'blueberry'], strawberry: ['草莓', 'strawberry'],
    peach: ['桃子', '白桃', '水蜜桃', 'peach'], honey: ['蜂蜜', 'honey'],
    chocolate: ['巧克力', 'chocolate'], pineapple: ['菠萝', '凤梨', 'pineapple'],
    floral: ['白色花香', '白花香', 'white floral', 'floral'], fruity: ['水果', '果香', 'fruity'],
    citrus: ['柑橘', '柑橘类', 'citrus'], berry: ['莓果', '浆果', 'berry'],
    sweet_basic: ['糖类', 'sugary'], green: ['草本', '植物感', 'vegetative']
  }
  const mentions = (word: string, source = normalized) => {
    if (!word.trim()) return false
    if (/^[a-z\s/]+$/i.test(word)) {
      const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
      return new RegExp(`(?:^|[^a-z])${escaped}(?=$|[^a-z])`).test(source)
    }
    return source.includes(word.toLowerCase())
  }
  const words = (item: { id: string; label: string; labelEn?: string }) => [item.label, flavorEnglish(item), ...(aliases[item.id] ?? [])]
  const matches = (item: { id: string; label: string; labelEn?: string }, source = normalized) => words(item).some(word => mentions(word, source))
  // Consume specific notes first so “Sweet orange” does not also add “Sweet”.
  let directions = normalized
  const specificWords = categories.flatMap(cat => cat.subcategories.flatMap(sub => sub.descriptors.flatMap(words)))
    .filter(word => mentions(word)).sort((a, b) => b.length - a.length)
  for (const word of specificWords) {
    const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
    directions = /^[a-z\s/]+$/i.test(word)
      ? directions.replace(new RegExp(`(^|[^a-z])${escaped}(?=$|[^a-z])`, 'g'), '$1 ')
      : directions.split(word.toLowerCase()).join(' ')
  }
  const result: (FlavorChoice & { categoryLabel: string })[] = []
  categories.forEach(category => {
    const categoryLabel = flavorCategoryLabel(category)
    const children: (FlavorChoice & { categoryLabel: string })[] = []
    category.subcategories.forEach(sub => {
      const leaves = sub.descriptors.filter(item => matches(item))
      if (leaves.length) {
        children.push(...leaves.map(item => ({ ...item, category: category.id, subcategory: sub.id, level: 'descriptor' as const, categoryLabel })))
      } else if (matches(sub, directions)) {
        children.push({ id: `subcategory:${category.id}/${sub.id}`, label: flavorSubcategoryLabel(sub), category: category.id, subcategory: sub.id, level: 'subcategory', categoryLabel })
      }
    })
    if (children.length) result.push(...children)
    else if (matches(category, directions)) result.push({ id: `category:${category.id}`, label: categoryLabel, category: category.id, level: 'category', categoryLabel })
  })
  return result.map(item => ({ ...item, color: flavorChoiceColor(item, categories) }))
}

/** Display metadata also supports catalogues created before descriptions were added. */
export function flavorNote(item: { id: string; label: string; labelEn?: string; description?: string }) {
  const note = flavorNotes[item.id] as { labelEn: string; description: string } | undefined
  return { labelEn: item.labelEn ?? note?.labelEn, description: item.description ?? note?.description ?? `类似${item.label}的香气或风味。` }
}

export function flavorCategoryLabel(item: { id: string; label: string }) {
  return item.id === 'fruity' && item.label === '果香' ? '水果' : item.label
}

export function flavorSubcategoryLabel(item: { id: string; label: string }) {
  const legacy = { citrus: ['柑橘', '柑橘类'], berry: ['浆果', '浆果类'], stone_fruit: ['核果', '核果类'] }[item.id]
  return legacy && item.label === legacy[0] ? legacy[1] : item.label
}

export interface FlavorChoice {
  color?: string
  id: string
  label: string
  category: string
  level?: 'category' | 'subcategory' | 'descriptor'
  subcategory?: string
}

export function conflictingFlavor(item: FlavorChoice, selected: FlavorChoice[], categories = FLAVOR_CATEGORIES) {
  const groupOf = (choice: FlavorChoice) => choice.subcategory ?? categories.find(cat => cat.id === choice.category)
    ?.subcategories.find(group => group.descriptors.some(note => note.id === choice.id))?.id
  return selected.find(existing => existing.id !== item.id && existing.category === item.category && (
    existing.level === 'category' || item.level === 'category' ||
    (groupOf(existing) === groupOf(item) && !!groupOf(item) && (existing.level === 'subcategory' || item.level === 'subcategory'))
  ))
}

/** Branch colors shared by the wheel, category chips and selected flavors. */
export function flavorColor(category: { id: string; color: string }) {
  return category.color
}

export function flavorEnglish(item: { id: string; label: string; labelEn?: string }) {
  const labels: Record<string, string> = {
    floral: 'Floral', fruity: 'Fruity', sour_fermented: 'Sour / Fermented', green_vegetal: 'Green / Vegetative',
    other: 'Other', roasted: 'Roasted', spices: 'Spices', nutty_cocoa: 'Nutty / Cocoa', sweet: 'Sweet',
    floral_light: 'Delicate floral', floral_intense: 'Intense floral', berry: 'Berry', citrus: 'Citrus',
    stone_fruit: 'Stone fruit', tropical: 'Tropical fruit', fermented: 'Fermented', sour: 'Sour',
    green: 'Vegetative', distinct: 'Distinct', roast_basic: 'Toasted', roast_deep: 'Dark roast',
    spice_warm: 'Warm spices', spice_pungent: 'Pungent spices', nutty: 'Nutty', cocoa: 'Cocoa', sweet_basic: 'Sugar'
  }
  return item.labelEn ?? labels[item.id] ?? flavorNote(item).labelEn ?? ''
}

/** 按具体风味取色，历史标签在词库删除后仍可使用颜色快照。 */
export function flavorChoiceColor(item: FlavorChoice, categories = FLAVOR_CATEGORIES) {
  const cat = categories.find(category => category.id === item.category)
  if (!cat) return isFlavorColor(item.color) ? item.color : recommendFlavorColor(item)
  const parentColor = resolveFlavorColor(cat)
  if (item.level === 'category') return parentColor
  const group = cat.subcategories.find(sub => sub.id === item.subcategory || sub.descriptors.some(note => note.id === item.id))
  if (!group) return isFlavorColor(item.color) ? item.color : recommendFlavorColor(item, parentColor)
  const groupColor = resolveFlavorColor(group, parentColor)
  if (item.level === 'subcategory') return groupColor
  const note = group.descriptors.find(entry => entry.id === item.id)
  return note ? resolveFlavorColor(note, groupColor) : isFlavorColor(item.color) ? item.color : recommendFlavorColor(item, groupColor)
}

export function mixedFlavorColor(items: FlavorChoice[], categories = FLAVOR_CATEGORIES) {
  const unique = [...new Map(items.map(item => [item.id, item])).values()]
  return mixFlavorColors(unique.map(item => flavorChoiceColor(item, categories)))
}

/** 编辑后的名称按 ID 关联；已删除的词保留记录中原有的名称。 */
export function flavorChoiceLabel(item: FlavorChoice, categories = FLAVOR_CATEGORIES) {
  const category = categories.find(cat => cat.id === item.category)
  if (category && item.level === 'category') return flavorCategoryLabel(category)
  const group = category?.subcategories.find(sub => sub.id === item.subcategory)
  if (group && item.level === 'subcategory') return flavorSubcategoryLabel(group)
  return category?.subcategories.flatMap(sub => sub.descriptors).find(note => note.id === item.id)?.label ?? item.label
}

/** 允许分支在第一、二层结束；不补造重复的子风味。 */
export function validateFlavorCategories(value: unknown): asserts value is FlavorCategory[] {
  if (!Array.isArray(value) || !value.length) throw new Error('请至少保留一个风味大类')
  const categoryIds = new Set<string>(), descriptorIds = new Set<string>()
  const node = (item: any, ids: Set<string>) => {
    if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.id) || typeof item.label !== 'string' || !item.label.trim()) throw new Error('请填写有效的风味名称')
    if (ids.has(item.id)) throw new Error('风味编号重复，请重新添加')
    ids.add(item.id)
    if (item.color !== undefined && !isFlavorColor(item.color)) throw new Error('颜色格式为 # 加六位十六进制数')
    if (item.colorMode !== undefined && !['fixed', 'inherit'].includes(item.colorMode)) throw new Error('风味颜色模式有误')
    for (const key of ['labelEn', 'description']) if (item[key] != null && typeof item[key] !== 'string') throw new Error('风味说明格式有误')
  }
  value.forEach(category => {
    node(category, categoryIds)
    if (!/^#[0-9a-f]{6}$/i.test(category.color) || !Array.isArray(category.subcategories)) throw new Error('大类颜色或子类格式有误')
    const groups = new Set<string>()
    category.subcategories.forEach((group: FlavorSubcategory) => {
      node(group, groups)
      if (!Array.isArray(group.descriptors)) throw new Error('细分风味格式有误')
      group.descriptors.forEach(item => node(item, descriptorIds))
    })
  })
}
