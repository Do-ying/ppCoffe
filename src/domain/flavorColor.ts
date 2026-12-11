import palette from './flavor-palette.json'

export interface ColorNode {
  id: string
  label: string
  labelEn?: string
  color?: string
  colorMode?: 'fixed' | 'inherit'
}
export const FLAVOR_PALETTE = palette
export const isFlavorColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const rgb = (hex: string) => hex.slice(1).match(/../g)!.map(value => parseInt(value, 16) / 255)
const hex = (channels: number[]) => '#' + channels.map(value => Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
export function tintFlavorColor(color: string, amount: number, background = '#FFFFFF') {
  const base = rgb(background)
  return hex(rgb(color).map((value, index) => base[index] + (value - base[index]) * amount))
}
const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

/** 已知名称优先匹配；未知名称只在父级色系内做稳定的明暗变化。 */
export function recommendFlavorColor(node: ColorNode, parent = '#8B8390') {
  const names = palette.names as Record<string, string>
  const known = names[normalize(node.label)] || names[normalize(node.labelEn ?? '')]
    || (palette.leaf as Record<string, string>)[node.id]
    || (palette.group as Record<string, string>)[node.id]
    || (palette.category as Record<string, string>)[node.id]
  if (known) return known
  let hash = 0
  for (const char of node.id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
  return tintFlavorColor(parent, .88 + (hash % 7) / 100, hash % 2 ? '#FFFFFF' : '#000000')
}
export function resolveFlavorColor(node: ColorNode, parent?: string) {
  if (node.colorMode === 'inherit' && parent) return parent
  return isFlavorColor(node.color) ? node.color : recommendFlavorColor(node, parent)
}

const linear = (value: number) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
const gamma = (value: number) => value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055
function toLab(color: string) {
  const [r, g, b] = rgb(color).map(linear)
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b)
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b)
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
  return [.2104542553 * l + .7936177850 * m - .0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + .4505937099 * s,
    .0259040371 * l + .7827717662 * m - .8086757660 * s]
}
function labRgb([L, a, b]: number[]) {
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3
  const m = (L - .1055613458 * a - .0638541728 * b) ** 3
  const s = (L - .0894841775 * a - 1.2914855480 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
    -.0041960863 * l - .7034186147 * m + 1.7076147010 * s].map(gamma)
}
function labHex(lab: number[]) {
  let channels = labRgb(lab)
  if (channels.some(value => value < 0 || value > 1)) {
    // 保持色相和明度，收敛到设备可显示的色域。
    let low = 0, high = 1
    for (let i = 0; i < 18; i++) {
      const scale = (low + high) / 2
      const test = labRgb([lab[0], lab[1] * scale, lab[2] * scale])
      if (test.every(value => value >= 0 && value <= 1)) low = scale
      else high = scale
    }
    channels = labRgb([lab[0], lab[1] * low, lab[2] * low])
  }
  return hex(channels)
}

/** 等比例混合；圆周平均色相，选择顺序不改变结果。 */
export function mixFlavorColors(colors: string[]) {
  const valid = colors.filter(isFlavorColor).map(value => value.toUpperCase()).sort()
  if (!valid.length) return undefined
  if (valid.every(value => value === valid[0])) return valid[0]
  const labs = valid.map(toLab)
  const mean = labs.reduce((sum, lab) => sum.map((value, index) => value + lab[index] / labs.length), [0, 0, 0])
  const chroma = labs.reduce((sum, lab) => sum + Math.hypot(lab[1], lab[2]) / labs.length, 0)
  const direction = Math.hypot(mean[1], mean[2])
  if (direction < .00001) return labHex(mean)
  return labHex([mean[0], mean[1] / direction * chroma, mean[2] / direction * chroma])
}
function luminance(color: string) {
  const c = rgb(color).map(linear)
  return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]
}
export function flavorContrast(first: string, second: string) {
  const a = luminance(first), b = luminance(second)
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
}
export function flavorTextColor(background: string) {
  const dark = '#282627'
  const darkContrast = flavorContrast(background, dark), whiteContrast = flavorContrast(background, '#FFFFFF')
  return Math.max(darkContrast, whiteContrast) >= 4.5 ? darkContrast >= whiteContrast ? dark : '#FFFFFF' : '#000000'
}
