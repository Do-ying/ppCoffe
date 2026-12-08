import type { Bean } from './types'

export type BeanPreset = Pick<Bean, 'name' | 'origin' | 'process'>

export const BEAN_PRESETS: BeanPreset[] = [
  {
    name: '耶加雪菲 · 科契尔 水洗 G1',
    origin: { country: '埃塞俄比亚', region: 'Yirgacheffe', farm: 'Kochere' },
    process: 'washed'
  },
  {
    name: '哥伦比亚 · 慧兰 El Diviso',
    origin: { country: '哥伦比亚', region: 'Huila', farm: 'El Diviso' },
    process: 'other'
  },
  {
    name: '巴西 · 喜拉多 拼配',
    origin: { country: '巴西', region: 'Cerrado Mineiro' },
    process: 'other'
  },
  {
    name: '巴西 · 米纳斯吉拉斯 日晒',
    origin: { country: '巴西', region: 'Minas Gerais' },
    process: 'natural'
  }
]

const ORIGIN_NAMES: Record<string, readonly [string, string, ...string[]]> = {
  '巴西': ['巴西', 'Brazil', 'Brasil'],
  '埃塞俄比亚': ['埃塞俄比亚', 'Ethiopia'],
  '哥伦比亚': ['哥伦比亚', 'Colombia'],
  '肯尼亚': ['肯尼亚', 'Kenya'],
  '中国': ['中国', 'China'],
  '巴拿马': ['巴拿马', 'Panama', 'Panamá'],
  '米纳斯吉拉斯': ['米纳斯吉拉斯', 'Minas Gerais', '米纳斯'],
  '喜拉多': ['喜拉多', 'Cerrado Mineiro', 'Cerrado'],
  '耶加雪菲': ['耶加雪菲', 'Yirgacheffe', 'Yirga Chefe'],
  '慧兰': ['慧兰', 'Huila', '惠拉', '薇拉'],
  '科契尔': ['科契尔', 'Kochere'],
  '卡杜艾': ['卡杜艾', 'Catuaí', 'Catuai'],
  '波旁': ['波旁', 'Bourbon'],
  '瑰夏': ['瑰夏', 'Gesha', 'Geisha']
}

export const catalogKey = (value = '') => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

export function catalogNames(value: string): readonly string[] {
  const key = catalogKey(value)
  return Object.values(ORIGIN_NAMES).find(names => names.some(name => catalogKey(name) === key)) ?? [value]
}

export function sameCatalogName(a?: string, b?: string) {
  return catalogKey(catalogNames(a ?? '')[0]) === catalogKey(catalogNames(b ?? '')[0])
}
