import type { ResolvedTheme } from '../store/useTheme'
import type { CurveStage } from '../domain/types'

/**
 * Canvas 绘图配色
 *
 * Canvas API 读不到 CSS 变量，所以这里维护一份与 themes.scss 对应的调色板，
 * 运行时按当前主题取用，保证图表在浅色下依然清晰。
 */

export interface ChartPalette {
  line: string
  lineStrong: string
  text: string
  textDim: string
  textMute: string
  signal: string
  amber: string
  danger: string
  ok: string
  stage: Record<CurveStage, string>
  axis: string[]
}

const DARK: ChartPalette = {
  line: '#383a40',
  lineStrong: '#53555e',
  text: '#f1f1f3',
  textDim: '#bec1c9',
  textMute: '#9a9da8',
  signal: '#efeff1',
  amber: '#dbc095',
  danger: '#f0938a',
  ok: '#a5b8d1',
  stage: {
    preinfusion: '#a5b8d1',
    bloom: '#c6b3d2',
    extraction: '#b3b5c1',
    drawdown: '#d6ba97'
  },
  axis: ['#c9ccd3', '#d6ba97', '#a5b8d1', '#c6b3d2', '#d0a4a3', '#a7adb9']
}

const LIGHT: ChartPalette = {
  line: '#dbdee2',
  lineStrong: '#c4c8cf',
  text: '#232427',
  textDim: '#555861',
  textMute: '#666974',
  signal: '#26272a',
  amber: '#735324',
  danger: '#c0392b',
  ok: '#486783',
  stage: {
    preinfusion: '#425c76',
    bloom: '#6f5d78',
    extraction: '#555861',
    drawdown: '#846138'
  },
  axis: ['#50535a', '#846138', '#425c76', '#6f5d78', '#955e5d', '#6b7080']
}

export function chartPalette(theme: ResolvedTheme): ChartPalette {
  return theme === 'light' ? LIGHT : DARK
}
