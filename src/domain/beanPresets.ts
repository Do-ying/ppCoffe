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
  }
]
