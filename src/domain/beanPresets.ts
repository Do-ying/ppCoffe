import type { Bean } from './types'
import { BEAN_REFERENCES } from './beanReference'

export type BeanPreset = Pick<Bean, 'name' | 'origin'> & Partial<Pick<Bean, 'process'>> & {
  reference?: (typeof BEAN_REFERENCES)[number]['reference']
}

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
  },
  ...BEAN_REFERENCES
]

const ORIGIN_NAMES: Record<string, readonly string[]> = {
  '巴西': ['巴西', 'Brazil', 'Brasil'],
  '埃塞俄比亚': ['埃塞俄比亚', 'Ethiopia'],
  '哥伦比亚': ['哥伦比亚', 'Colombia'],
  '肯尼亚': ['肯尼亚', 'Kenya'],
  '中国': ['中国', 'China'],
  '巴拿马': ['巴拿马', 'Panama', 'Panamá'],
  '牙买加': ['牙买加', 'Jamaica'],
  '美国': ['美国', 'United States', 'USA'],
  '危地马拉': ['危地马拉', 'Guatemala'],
  '印度': ['印度', 'India'],
  '萨尔瓦多': ['萨尔瓦多', 'El Salvador'],
  '法国': ['法国', 'France'],
  '洪都拉斯': ['洪都拉斯', 'Honduras'],
  '乌干达': ['乌干达', 'Uganda'],
  '东帝汶': ['东帝汶', 'Timor-Leste', 'East Timor'],
  '马来西亚': ['马来西亚', 'Malaysia'],
  '菲律宾': ['菲律宾', 'Philippines'],
  '塞拉利昂': ['塞拉利昂', 'Sierra Leone'],
  '南非': ['南非', 'South Africa'],
  '喀麦隆': ['喀麦隆', 'Cameroon'],
  '米纳斯吉拉斯': ['米纳斯吉拉斯', 'Minas Gerais', '米纳斯'],
  '喜拉多': ['喜拉多', 'Cerrado Mineiro', 'Cerrado', '米纳斯吉拉斯塞拉多'],
  '耶加雪菲': ['耶加雪菲', 'Yirgacheffe', 'Yirga Chefe'],
  '慧兰': ['慧兰', 'Huila', '惠拉', '薇拉', '蕙兰', '蕙兰省'],
  '科契尔': ['科契尔', 'Kochere'],
  '卡杜艾': ['卡杜艾', 'Catuaí', 'Catuai'],
  '铁皮卡': ['铁皮卡', 'Typica'],
  '波旁': ['波旁', 'Bourbon'],
  '瑰夏': ['瑰夏', 'Gesha', 'Geisha'],
  '蓝山': ['蓝山', 'Blue Mountains'],
  '夏威夷大岛科纳': ['夏威夷大岛科纳', 'Kona', '科纳'],
  '韦韦特南戈': ['韦韦特南戈', 'Huehuetenango'],
  '卡纳塔克邦': ['卡纳塔克邦', 'Karnataka'],
  '圣安娜': ['圣安娜', 'Santa Ana'],
  '查拉特南戈': ['查拉特南戈', 'Chalatenango'],
  '博克特': ['博克特', 'Boquete'],
  '锡达马': ['锡达马', 'Sidama'],
  '翡翠庄园': ['翡翠庄园', 'Hacienda La Esmeralda', 'La Esmeralda'],
  'Domaine des Caféiers': ['Domaine des Caféiers', 'Ferme Sliti'],
  '高产咖啡': ['高产咖啡', 'Excelsa', 'C. dewevrei', '埃克塞尔萨']
}

export const catalogKey = (value = '') => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase()

const originAliases = new Map<string, readonly string[]>()
const aliases = [
  ...Object.values(ORIGIN_NAMES),
  ...BEAN_REFERENCES.filter(entry => entry.name === entry.origin.variety)
    .map(entry => [entry.name, ...entry.reference.aliases])
]
for (const names of aliases) {
  for (const name of names) {
    const key = catalogKey(name)
    if (!originAliases.has(key)) originAliases.set(key, names)
  }
}

export function catalogNames(value: string): readonly string[] {
  return originAliases.get(catalogKey(value)) ?? [value]
}

export function sameCatalogName(a?: string, b?: string) {
  return catalogKey(catalogNames(a ?? '')[0]) === catalogKey(catalogNames(b ?? '')[0])
}
