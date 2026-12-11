import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { Button, ScrollView, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useFlavorCatalog } from '../../store/useFlavorCatalog'
import { flavorColor, flavorChoiceColor, flavorEnglish, conflictingFlavor, type FlavorChoice, flavorCategoryLabel, flavorSubcategoryLabel, flavorNote, type FlavorCategory, type FlavorSubcategory } from '../../domain/flavor'
import FlavorChip from '../flavor-chip'
import { resolveFlavorColor, tintFlavorColor, flavorTextColor } from '../../domain/flavorColor'
import { useResolvedTheme } from '../../store/useTheme'
import './index.scss'

export type FlavorSelection = FlavorChoice
type Level = 'overview' | 'category' | 'subcategory'
type Flavor = FlavorSubcategory['descriptors'][number]
type Sector = {
  id: string; start: number; end: number; inner: number; outer: number; size: number
  label: string; labelEn: string; category: FlavorCategory; sub?: FlavorSubcategory; flavor?: Flavor
}
type Rect = { left: number; top: number; width: number; height: number }
let nextWheelId = 0
const angleDelta = (angle: number) => ((angle % 360) + 540) % 360 - 180

// All categories remain on one wheel. A focused branch gains angular space.
function sectorsFor(categories: FlavorCategory[], level: Level, categoryId: string, subId: string) {
  const sectors: Sector[] = []
  const weight = (id: string) => {
    const cat = categories.find(item => item.id === id)!
    return level === 'overview' ? Math.max(6, cat.subcategories.reduce((sum, group) => sum + group.descriptors.length, 0)) : id === categoryId ? 5 : 1
  }
  const total = categories.reduce((sum, cat) => sum + weight(cat.id), 0)
  let start = 0
  categories.forEach(cat => {
    const end = start + 360 * weight(cat.id) / total
    sectors.push({ id: cat.id, category: cat, label: flavorCategoryLabel(cat), labelEn: flavorEnglish(cat), start, end, inner: 90, outer: 200, size: 34 })
    const groupWeight = (id: string) => level === 'overview' ? Math.max(1, cat.subcategories.find(group => group.id === id)!.descriptors.length) : level === 'subcategory' && cat.id === categoryId && id === subId ? 4 : 1
    const groupTotal = cat.subcategories.reduce((sum, group) => sum + groupWeight(group.id), 0)
    let left = start
    cat.subcategories.forEach(group => {
      const right = left + (end - start) * groupWeight(group.id) / groupTotal
      sectors.push({ id: `${cat.id}/${group.id}`, category: cat, sub: group, label: flavorSubcategoryLabel(group), labelEn: flavorEnglish(group), start: left, end: right, inner: 200, outer: 290, size: 29 })
      group.descriptors.forEach((item, index) => {
        const width = (right - left) / group.descriptors.length
        sectors.push({ id: `${cat.id}/${group.id}/${item.id}`, category: cat, sub: group, flavor: item, label: item.label, labelEn: flavorEnglish(item), start: left + width * index, end: left + width * (index + 1), inner: 290, outer: 396, size: level === 'overview' ? 24 : 32 })
      })
      left = right
    })
    start = end
  })
  return sectors
}
function wheelImage(sectors: Sector[], selectedId: string | undefined, selected: FlavorSelection[], wheelRotation: number, focusedCategoryId?: string) {
  const point = (r: number, a: number) => {
    const rad = (a - 90) * Math.PI / 180
    return [400 + r * Math.cos(rad), 400 + r * Math.sin(rad)]
  }
  const shapes = sectors.map(s => {
    const { start, end, inner, outer } = s
    const large = end - start > 180 ? 1 : 0
    const middle = (start + end) / 2
    const d = end - start >= 359.99
      ? `M${point(outer, start)} A${outer},${outer} 0 0 1 ${point(outer, middle)} A${outer},${outer} 0 0 1 ${point(outer, end)} L${point(inner, end)} A${inner},${inner} 0 0 0 ${point(inner, middle)} A${inner},${inner} 0 0 0 ${point(inner, start)} Z`
      : `M${point(outer, start)} A${outer},${outer} 0 ${large} 1 ${point(outer, end)} L${point(inner, end)} A${inner},${inner} 0 ${large} 0 ${point(inner, start)} Z`
    const saved = selected.some(item => item.level === 'category' ? s.id === item.category
      : item.level === 'subcategory' ? s.id === `${item.category}/${item.subcategory}` : !!s.flavor && s.flavor.id === item.id)
    const highlighted = !!s.flavor && s.flavor.id === selectedId
    const groupColor = s.sub ? resolveFlavorColor(s.sub, flavorColor(s.category)) : flavorColor(s.category)
    const baseColor = s.flavor ? resolveFlavorColor(s.flavor, groupColor) : groupColor
    const fill = tintFlavorColor(baseColor, s.flavor ? .91 : s.sub ? .93 : 1)
    const ink = flavorTextColor(fill)
    const outline = highlighted || saved ? ink : '#FFFFFF'
    const lineWidth = highlighted || saved ? 4 : 1.6
    const bg = `<path d="${d}" fill="${fill}" stroke="${outline}" stroke-width="${lineWidth}"/>`
    const angle = (start + end) / 2
    const r = (inner + outer) / 2
    const [x, y] = point(r, angle)
    const arc = (end - start) * Math.PI / 180 * r
    const label = s.label.replace(/\s*·\s*/g, '·')
    const radial = arc < label.length * s.size + 8
    const width = radial ? outer - inner - 7 : arc - 8
    const chars = Math.max(1, Math.floor(width / s.size))
    const lines = label.match(new RegExp(`.{1,${chars}}`, 'gu')) ?? [label]
    // Adjacent branches keep their colors and inner-ring names while a category is focused.
    const showText = (!focusedCategoryId || s.category.id === focusedCategoryId || !s.sub)
      && !(radial && lines.length * s.size > arc + 1)
    if (!showText && process.env.TARO_ENV !== 'h5') return bg
    const rotation = (((angle + wheelRotation + (radial ? -90 : 0)) % 180 + 270) % 180) - 90 - wheelRotation
    const englishSize = Math.max(18, s.size * .66)
    const englishHeight = englishSize * 1.25
    const showEnglish = showText && !!s.labelEn && (radial
      ? lines.length * s.size + englishHeight < arc - 4
      : lines.length * s.size + englishHeight < outer - inner - 6)
    const chineseTop = y - (showEnglish ? englishHeight / 2 : 0)
    const englishY = y + lines.length * s.size / 2 + englishSize * .25
    const englishWidth = Math.max(20, Math.min(width, s.labelEn.length * englishSize * .47))
    const chineseLines = lines.map((line, index) => ({ text: line, y: chineseTop + (index - (lines.length - 1) / 2) * s.size }))
    if (process.env.TARO_ENV === 'h5') return createElement('g', { key: s.id, 'data-flavor-id': s.id, 'data-selected': String(saved), 'data-preview': String(highlighted) },
      createElement('path', { d, fill, stroke: outline, strokeWidth: lineWidth }),
      showText && createElement('text', { textAnchor: 'middle', dominantBaseline: 'central', transform: `rotate(${rotation} ${x} ${y})`, fontSize: s.size, fontWeight: s.sub ? 450 : 550, fill: ink },
        chineseLines.map((line, index) => createElement('tspan', { key: index, x, y: line.y }, line.text)),
        showEnglish && createElement('tspan', { x, y: englishY, fontSize: englishSize, fontWeight: 400, fontFamily: 'Times New Roman, Times, serif', textLength: englishWidth, lengthAdjust: 'spacingAndGlyphs' }, s.labelEn)))
    const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const text = chineseLines.map(line => `<tspan x="${x}" y="${line.y}">${escape(line.text)}</tspan>`).join('')
    const english = showEnglish ? `<tspan x="${x}" y="${englishY}" font-family="Times New Roman, Times, serif" font-size="${englishSize}" font-weight="400" textLength="${englishWidth}" lengthAdjust="spacingAndGlyphs">${escape(s.labelEn)}</tspan>` : ''
    return `${bg}<text text-anchor="middle" dominant-baseline="central" transform="rotate(${rotation} ${x} ${y})" font-size="${s.size}" font-weight="500" fill="${ink}">${text}${english}</text>`
  })
  if (process.env.TARO_ENV === 'h5') return createElement('svg', { viewBox: '0 0 800 800', width: '100%', height: '100%', 'aria-hidden': true, style: { fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif' } }, shapes)
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800"><g font-family="sans-serif">${shapes.join('')}</g></svg>`)}`
}

export default function FlavorPicker({ selected, onToggle }: {
  selected: FlavorSelection[]
  onToggle: (item: FlavorSelection) => void
}) {
  const { theme } = useResolvedTheme()
  const surface = theme === 'dark' ? '#202124' : '#FFFFFF'
  const paint = (color: string, amount = .14) => {
    const backgroundColor = tintFlavorColor(color, amount, surface)
    return { backgroundColor, color: flavorTextColor(backgroundColor) }
  }
  const catalog = useFlavorCatalog()
  const { categories } = catalog
  const [level, setLevel] = useState<Level>('overview')
  const [categoryId, setCategoryId] = useState('')
  const [subcategoryId, setSubcategoryId] = useState('')
  const category = categories.find(item => item.id === categoryId) ?? categories[0]
  const sub: FlavorSubcategory = category.subcategories.find(item => item.id === subcategoryId) ?? category.subcategories[0] ?? { id: '', label: '', descriptors: [] }
  const [candidate, setCandidate] = useState<Flavor>()
  const [detail, setDetail] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [wheelId] = useState(() => `flavor-wheel-${++nextWheelId}`)
  const [sectors, setSectors] = useState(() => sectorsFor(categories, 'overview', '', ''))
  const geometry = useRef(sectors)
  const rotationRef = useRef(0)
  const animation = useRef<number>()
  const remembered = useRef<Record<string, number>>({ overview: 0 })
  const restorePosition = useRef(false)
  const positionKey = level === 'overview' ? 'overview' : `${level}/${category.id}${level === 'subcategory' ? '/' + sub.id : ''}`
  const focused = level !== 'overview'
  const terminal = level === 'category' ? !category.subcategories.length : level === 'subcategory' && !sub.descriptors.length
  const suppressClick = useRef(false)
  const lastCardTap = useRef<{ id: string; at: number }>()
  const gesture = useRef<{ x: number; y: number; cx: number; cy: number; previous: number; turn: number; moved: boolean }>()
  const wheel = useMemo(() => wheelImage(sectors, candidate?.id, selected, rotation, focused ? category.id : undefined), [sectors, candidate?.id, selected, rotation, focused, category.id])
  const selectedIds = new Set(selected.map(item => item.id))
  const broadChoice: FlavorChoice = level === 'category'
    ? { id: `category:${category.id}`, label: flavorCategoryLabel(category), category: category.id, level: 'category' }
    : { id: `subcategory:${category.id}/${sub.id}`, label: flavorSubcategoryLabel(sub), category: category.id, subcategory: sub.id, level: 'subcategory' }
  const broadConflict = conflictingFlavor(broadChoice, selected, categories)
  const candidateConflict = candidate ? conflictingFlavor({ ...candidate, category: category.id, subcategory: sub.id }, selected, categories) : undefined
  const broadColor = flavorChoiceColor(broadChoice, categories)
  const tint = paint(broadColor)
  const heading = flavorCategoryLabel(category)
  const subheading = flavorSubcategoryLabel(sub)

  const stopAnimation = () => {
    if (animation.current !== undefined) cancelAnimationFrame(animation.current)
    animation.current = undefined
  }
  const rotate = (value: number) => {
    rotationRef.current = value
    setRotation(value)
  }
  const animateWheel = (target: Sector[], targetRotation: number) => {
    stopAnimation()
    const from = geometry.current
    const fromRotation = rotationRef.current
    const turn = angleDelta(targetRotation - fromRotation)
    const started = Date.now()
    const duration = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 260
    const frame = () => {
      const progress = duration ? Math.min(1, (Date.now() - started) / duration) : 1
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = target.map((s, index) => {
        const prior = from[index]
        if (!prior || prior.id !== s.id) return s
        return { ...s, start: prior.start + (s.start - prior.start) * eased, end: prior.end + (s.end - prior.end) * eased, size: prior.size + (s.size - prior.size) * eased }
      })
      geometry.current = next
      setSectors(next)
      rotate(fromRotation + turn * eased)
      animation.current = progress < 1 ? requestAnimationFrame(frame) : undefined
    }
    frame()
  }

  useEffect(() => {
    const target = sectorsFor(categories, level, category.id, sub.id)
    const focus = target.find(s => level === 'overview' ? s.id === category.id : level === 'category' ? s.id === category.id : s.sub?.id === sub.id && !s.flavor && s.category.id === category.id)
    const targetRotation = restorePosition.current
      ? remembered.current[positionKey] ?? 0
      : level === 'overview' ? remembered.current.overview : -(focus ? (focus.start + focus.end) / 2 : 0)
    restorePosition.current = false
    animateWheel(target, targetRotation)
    return stopAnimation
  }, [categories, level, category.id, sub.id])

  useEffect(() => {
    if (level !== 'overview' && !categories.some(item => item.id === categoryId)) setLevel('overview')
    else if (level === 'subcategory' && !category.subcategories.some(item => item.id === subcategoryId)) setLevel('category')
    if (candidate) {
      const current = sub.descriptors.find(item => item.id === candidate.id)
      if (!current) { setCandidate(undefined); setDetail(false) }
      else if (current !== candidate) setCandidate(current)
    }
  }, [categories, categoryId, subcategoryId, category.id, sub.id, candidate, level])

  useEffect(() => () => stopAnimation(), [])

  const remember = () => { remembered.current[positionKey] = rotationRef.current }
  const openCategory = (cat: FlavorCategory) => {
    remember()
    lastCardTap.current = undefined
    if (level === 'category' && cat.id === category.id) {
      const sector = geometry.current.find(item => item.id === cat.id)
      if (sector) animateWheel(geometry.current, -(sector.start + sector.end) / 2)
    }
    setCategoryId(cat.id)
    setSubcategoryId(cat.subcategories[0]?.id ?? '')
    setLevel('category')
    setCandidate(undefined)
    setDetail(false)
  }
  const openSub = (group: FlavorSubcategory) => {
    remember()
    lastCardTap.current = undefined
    if (level === 'subcategory' && group.id === sub.id) {
      const sector = geometry.current.find(item => item.id === `${category.id}/${group.id}`)
      if (sector) animateWheel(geometry.current, -(sector.start + sector.end) / 2)
    }
    setSubcategoryId(group.id)
    setLevel('subcategory')
    setCandidate(undefined)
    setDetail(false)
  }
  const back = () => {
    if (detail) { setDetail(false); return }
    remember()
    restorePosition.current = true
    setLevel(level === 'subcategory' ? 'category' : 'overview')
    setCandidate(undefined)
  }
  const chooseFlavor = (item: Flavor, scroll = false) => {
    setCandidate(item)
    setDetail(false)
    const sector = geometry.current.find(s => s.flavor?.id === item.id)
    if (sector) animateWheel(geometry.current, -(sector.start + sector.end) / 2)
    if (scroll && typeof document !== 'undefined') {
      requestAnimationFrame(() => document.getElementById(`${wheelId}-card-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
    }
  }
  const addCandidate = (item: Flavor) => {
    const choice: FlavorChoice = { ...item, category: category.id, subcategory: sub.id, level: 'descriptor' }
    const conflict = conflictingFlavor(choice, selected, categories)
    if (conflict) { void Taro.showToast({ title: `请先移除「${conflict.label}」`, icon: 'none' }); return }
    setCandidate(item)
    if (!selectedIds.has(item.id)) onToggle({ ...choice, color: flavorChoiceColor(choice, categories) })
    setDetail(true)
    lastCardTap.current = undefined
  }
  const addBroad = () => {
    lastCardTap.current = undefined
    if (broadConflict || selectedIds.has(broadChoice.id)) return
    setCandidate(undefined)
    setDetail(false)
    const sector = geometry.current.find(item => item.id === (broadChoice.level === 'category' ? broadChoice.category : `${broadChoice.category}/${broadChoice.subcategory}`))
    if (sector) animateWheel(geometry.current, -(sector.start + sector.end) / 2)
    onToggle({ ...broadChoice, color: broadColor })
  }
  const tapBroad = () => {
    const now = Date.now()
    if (lastCardTap.current?.id === broadChoice.id && now - lastCardTap.current.at < 380) {
      addBroad()
      return
    }
    lastCardTap.current = { id: broadChoice.id, at: now }
  }
  const tapCard = (item: Flavor) => {
    const now = Date.now()
    if (lastCardTap.current?.id === item.id && now - lastCardTap.current.at < 380) {
      addCandidate(item)
      return
    }
    lastCardTap.current = { id: item.id, at: now }
    chooseFlavor(item)
  }
  const withRect = (use: (rect: Rect) => void) => {
    const element = typeof document !== 'undefined' && document.getElementById(wheelId)
    if (element) { use(element.getBoundingClientRect()); return }
    Taro.createSelectorQuery().select(`#${wheelId}`).boundingClientRect(rect => {
      if (rect && !Array.isArray(rect)) use(rect)
    }).exec()
  }
  const choose = (x: number, y: number) => withRect(rect => {
    const dx = x - rect.left - rect.width / 2, dy = y - rect.top - rect.width / 2
    const radius = Math.hypot(dx, dy) * 800 / rect.width
    if (radius < 90) { if (focused) back(); return }
    const angle = (Math.atan2(dx, -dy) * 180 / Math.PI - rotationRef.current + 720) % 360
    const hit = geometry.current.find(s => radius >= s.inner && radius <= s.outer && (angle - s.start + 720) % 360 < s.end - s.start)
    if (!hit) return
    if (!focused || hit.category.id !== category.id) openCategory(hit.category)
    else if (hit.sub && (level === 'category' || hit.sub.id !== sub.id)) openSub(hit.sub)
    else if (hit.flavor) chooseFlavor(hit.flavor, true)
  })
  const finishDrag = () => {
    const moved = gesture.current?.moved
    const turn = gesture.current?.turn ?? 0
    gesture.current = undefined
    setDragging(false)
    if (!moved || !focused) return
    const atTop = (720 - rotationRef.current) % 360
    const nearest = geometry.current.filter(s => !s.sub).reduce((a, b) =>
      Math.abs(angleDelta((a.start + a.end) / 2 - atTop)) < Math.abs(angleDelta((b.start + b.end) / 2 - atTop)) ? a : b)
    if (nearest.category.id !== category.id) openCategory(nearest.category)
    else if (level === 'category' && Math.abs(turn) > 24) {
      const index = categories.findIndex(cat => cat.id === category.id)
      openCategory(categories[(index + (turn < 0 ? 1 : -1) + categories.length) % categories.length])
    }
    else if (level === 'subcategory') {
      const groups = geometry.current.filter(s => s.category.id === category.id && s.sub && !s.flavor)
      if (!groups.length) { openCategory(category); return }
      const group = groups.reduce((a, b) =>
        Math.abs(angleDelta((a.start + a.end) / 2 - atTop)) < Math.abs(angleDelta((b.start + b.end) / 2 - atTop)) ? a : b)
      if (group.sub?.id !== sub.id) openSub(group.sub!)
      else animateWheel(geometry.current, -(group.start + group.end) / 2)
    } else animateWheel(geometry.current, -(nearest.start + nearest.end) / 2)
  }

  return (
    <View className="flavor-picker">
      <View className="flavor-picker__navigation">
        {focused ? <Button className="flavor-picker__back flavor-picker__nav-leading" onClick={back}><View className="flavor-picker__arrow" />{detail ? subheading : level === 'subcategory' ? heading : '上一级'}</Button> : <View className="flavor-picker__nav-leading" />}
        <Button className="flavor-picker__back" onClick={() => void Taro.navigateTo({ url: '/pages/settings/flavors/index' })}>管理风味</Button>
        {focused && <Button className="flavor-picker__back" onClick={() => { remember(); restorePosition.current = true; setLevel('overview'); setDetail(false); setCandidate(undefined) }}>全图</Button>}
      </View>
      <View className={`flavor-picker__viewport${focused ? ' flavor-picker__viewport--fan' : ''}`}>
        <Button id={wheelId} className="flavor-picker__wheel" aria-label="风味轮盘，沿圆周拖动旋转，松手切换分类"
          onTouchStart={event => {
            suppressClick.current = false
            stopAnimation()
            const touch = event.touches[0]
            if (!touch || event.touches.length !== 1) { gesture.current = undefined; suppressClick.current = true; return }
            const x = touch.clientX, y = touch.clientY
            withRect(rect => {
              const cx = rect.left + rect.width / 2, cy = rect.top + rect.width / 2
              gesture.current = { x, y, cx, cy, previous: Math.atan2(y - cy, x - cx), turn: 0, moved: false }
            })
          }}
          onTouchMove={event => {
            if (event.touches.length !== 1) { gesture.current = undefined; setDragging(false); suppressClick.current = true; return }
            const touch = event.touches[0], g = gesture.current
            if (!touch || !g) return
            const x = touch.clientX, y = touch.clientY
            if (!g.moved && Math.hypot(x - g.x, y - g.y) < 5) return
            g.moved = true
            setDragging(true)
            suppressClick.current = true
            const angle = Math.atan2(y - g.cy, x - g.cx)
            const delta = angleDelta((angle - g.previous) * 180 / Math.PI)
            if (Math.hypot(x - g.cx, y - g.cy) > 14) {
              g.turn += delta
              rotate(rotationRef.current + delta)
            }
            g.previous = angle
            event.stopPropagation()
          }}
          onTouchEnd={finishDrag}
          onTouchCancel={() => { gesture.current = undefined; setDragging(false); suppressClick.current = true }}
          onClick={event => {
            if (suppressClick.current) { suppressClick.current = false; return }
            const point = event as unknown as { detail?: { x?: number; y?: number }; clientX?: number; clientY?: number }
            const x = point.clientX ?? point.detail?.x, y = point.clientY ?? point.detail?.y
            if (x != null && y != null) choose(x, y)
          }}>
          <View className="flavor-picker__disc" style={{ ...(process.env.TARO_ENV === 'h5' ? {} : { backgroundImage: `url("${wheel}")` }), transform: `rotate(${rotation}deg)` }}>{process.env.TARO_ENV === 'h5' && wheel}</View>
          {!focused && <View className="flavor-picker__center"><Text>咖啡</Text><Text>风味</Text></View>}
        </Button>
      </View>
      <Text className="flavor-picker__rotate-hint">{dragging ? '轮盘随手指旋转' : focused ? '沿圆周滑动切换分类 · 轻点继续探索' : '沿圆周滑动 · 点击分类逐层放大'}</Text>
      {catalog.isError && <Button className="flavor-picker__retry" onClick={() => void catalog.refetch()}>资料加载失败，点击重试 · 正在使用内置风味库</Button>}
      {!detail && level === 'overview' && <>
        <View className="flavor-picker__categories">
          {categories.map(cat => <Button key={cat.id} className="flavor-picker__category" style={paint(flavorColor(cat), .17)} onClick={() => openCategory(cat)}>
            <Text className="flavor-picker__card-title">{flavorCategoryLabel(cat)}</Text>
            <Text className="flavor-picker__card-description">{cat.subcategories.map(flavorSubcategoryLabel).join(' · ') || cat.description || '无细分，可直接记录'}</Text>
          </Button>)}
        </View>
        <Text className="flavor-picker__credit">风味分类参考 SCA / WCR · 2016</Text>
      </>}
      {focused && <View className="flavor-picker__path" style={tint} ariaRole="navigation" ariaLabel="风味层级">
        <Button className="flavor-picker__crumb" data-level="category" ariaLabel={`聚焦${heading}大类`} onClick={() => openCategory(category)}>{heading}</Button>
        {level === 'subcategory' && <>
          <Text className="flavor-picker__path-separator" ariaHidden>·</Text>
          <Button className="flavor-picker__crumb" data-level="subcategory" ariaLabel={`聚焦${subheading}子类`} onClick={() => openSub(sub)}>{subheading}</Button>
        </>}
        {detail && candidate && <>
          <Text className="flavor-picker__path-separator" ariaHidden>·</Text>
          <Button className="flavor-picker__crumb" data-level="descriptor" ariaLabel={`聚焦${candidate.label}风味`} onClick={() => { chooseFlavor(candidate); setDetail(true) }}>{candidate.label}</Button>
        </>}
      </View>}
      {focused && !detail && <View className={`flavor-picker__broad${selectedIds.has(broadChoice.id) ? ' flavor-picker__broad--selected' : ''}`} style={{ ...tint, borderColor: tintFlavorColor(broadColor, selectedIds.has(broadChoice.id) ? .65 : .4, surface) }} onClick={tapBroad}>
        <View className="flavor-picker__broad-copy"><Text className="flavor-picker__broad-label">{terminal ? '记录风味' : '记录大致风味'}</Text><Text className="flavor-picker__broad-name">{broadChoice.label}</Text><Text className="flavor-picker__broad-english">{flavorEnglish(level === 'category' ? category : sub)}</Text></View>
        <Button className="flavor-picker__broad-add" disabled={!!broadConflict || selectedIds.has(broadChoice.id)} onClick={event => { event.stopPropagation(); addBroad() }}>
          {selectedIds.has(broadChoice.id) ? <><View className="flavor-picker__broad-check" /><Text>已选中</Text></> : '添加风味'}
        </Button>
        {broadConflict && <Text className="flavor-picker__conflict">先移除「{broadConflict.label}」，再添加这个大致风味。</Text>}
      </View>}
      {!detail && level === 'category' && <View className="flavor-picker__groups">
        {category.subcategories.map(group => <Button key={group.id} className="flavor-picker__group" style={paint(resolveFlavorColor(group, flavorColor(category)), .12)} onClick={() => openSub(group)}>
          <Text className="flavor-picker__card-title">{flavorSubcategoryLabel(group)}</Text>
          <Text className="flavor-picker__card-description">{group.descriptors.map(item => item.label).join(' · ') || group.description || '无细分，可直接记录'}</Text>
          <View className="flavor-picker__chevron" />
        </Button>)}
      </View>}
      {focused && terminal && <View className="flavor-picker__leaf-hint"><Text>{(level === 'category' ? category.description : sub.description) || '此分类没有下级风味，可直接添加当前风味。'}</Text><Text>单击上方「添加风味」，或双击风味卡片添加。</Text></View>}
      {level === 'subcategory' && sub.descriptors.length > 0 && (detail && candidate ? <View className="flavor-picker__detail" style={paint(flavorChoiceColor({ ...candidate, category: category.id, subcategory: sub.id }, categories), .2)}>
        <View className="flavor-picker__detail-head"><Text className="flavor-picker__detail-title">{candidate.label}</Text><Text className="flavor-picker__added">{selectedIds.has(candidate.id) ? '已添加' : '已移除'}</Text></View>
        {flavorNote(candidate).labelEn && <Text className="flavor-picker__english">{flavorNote(candidate).labelEn}</Text>}
        <Text className="flavor-picker__card-description">{flavorNote(candidate).description}</Text>
      </View> : <>
        <View className="flavor-picker__cards">
          {sub.descriptors.map(item => <Button key={item.id} id={`${wheelId}-card-${item.id}`} aria-pressed={candidate?.id === item.id}
            className={`flavor-picker__card${candidate?.id === item.id ? ' flavor-picker__card--selected' : ''}`}
            style={{ ...paint(flavorChoiceColor({ ...item, category: category.id, subcategory: sub.id }, categories), candidate?.id === item.id ? .28 : .13), borderColor: candidate?.id === item.id ? flavorChoiceColor({ ...item, category: category.id, subcategory: sub.id }, categories) : 'transparent' }}
            onClick={() => tapCard(item)}>
            <Text className="flavor-picker__card-title">{item.label}</Text>
            {candidate?.id === item.id && <View className="flavor-picker__check" />}
            {selectedIds.has(item.id) && <Text className="flavor-picker__added">已添加</Text>}
            <Text className="flavor-picker__card-description">{flavorNote(item).description}</Text>
          </Button>)}
        </View>
        {candidateConflict && <Text className="flavor-picker__conflict">已选「{candidateConflict.label}」，移除后可添加该细分风味。</Text>}
        <Button className="flavor-picker__add" style={{ color: candidate && !candidateConflict ? 'var(--text)' : 'var(--text-mute)' }} disabled={!candidate || !!candidateConflict} onClick={() => candidate && addCandidate(candidate)}>{candidate && selectedIds.has(candidate.id) ? '查看风味详情' : '添加风味'}</Button>
        <Text className="flavor-picker__double-hint">单击预览，双击卡片快捷添加</Text>
      </>)}
      {detail && <Text className="flavor-picker__detail-hint">返回{subheading}，可继续累加其他风味。</Text>}
      {focused && <ScrollView scrollX className="flavor-picker__scroll" showScrollbar={false}>
        <View className="flavor-picker__options">{categories.map(cat => <FlavorChip key={cat.id} label={flavorCategoryLabel(cat)} color={flavorColor(cat)} selected={category.id === cat.id} onClick={() => openCategory(cat)} />)}</View>
      </ScrollView>}
    </View>
  )
}
