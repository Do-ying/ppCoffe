import { useEffect, useMemo, useRef } from 'react'
import Taro from '@tarojs/taro'
import { Canvas } from '@tarojs/components'
import type { RoastCurvePoint, RoastEvent } from '../../domain/types'
import { ROAST_EVENT_LABELS } from '../../domain/types'
import { chartPalette } from '../../styles/colors'
import { createChartContext } from '../../platform/chartContext'
import { useResolvedTheme } from '../../store/useTheme'

/**
 * 烘焙曲线图（Canvas 自绘）
 *
 * 三通道：
 *   BT  豆温     —— 主曲线（信号色，粗）
 *   ET  环境温   —— 次曲线（琥珀色，细）
 *   RoR 升温率   —— 副轴（危险色，细）
 * 另有阶段色带（脱水 / 梅纳 / 发展）与事件标记（投豆 / 回温点 / 脱水结束 / 一爆 / 下豆）
 */

let chartSeq = 0

export interface RoastCurveChartProps {
  points: RoastCurvePoint[]
  events: RoastEvent[]
  height?: number
  developmentSeconds?: number
  /** 叠加对比批次 */
  overlays?: { label: string; points: RoastCurvePoint[]; color?: string }[]
}

export default function RoastCurveChart({
  points,
  events,
  height = 280,
  developmentSeconds,
  overlays = []
}: RoastCurveChartProps) {
  const canvasId = useMemo(() => `pp_roast_${++chartSeq}`, [])
  const drawRef = useRef<() => boolean>(() => true)
  const { theme } = useResolvedTheme()

  const width = useMemo(() => {
    try {
      const sys = Taro.getSystemInfoSync()
      return Math.max(240, sys.windowWidth - 48)
    } catch {
      return 320
    }
  }, [])

  const draw = (): boolean => {
    if (!points.length) return true
    const ctx = createChartContext(canvasId)
    if (!ctx) return false
    const C = chartPalette(theme)

    const padL = 36
    const padR = 46
    const padT = 80
    const padB = 30
    const w = width - padL - padR
    const h = height - padT - padB

    const allPoints = [...points, ...overlays.flatMap(o => o.points)]
    const maxT = Math.max(...allPoints.map(p => p.t), ...events.map(e => e.atSecond), 1)
    const temperatures = [...allPoints.flatMap(p => [p.bt, p.et]), ...events.map(e => e.temperature)].filter(Number.isFinite)
    const minTemp = Math.floor(Math.min(...temperatures, 100) / 20) * 20
    const maxTemp = Math.ceil(Math.max(...temperatures, minTemp + 20) / 20) * 20
    const minRor = Math.floor(Math.min(...allPoints.map(p => p.ror).filter(Number.isFinite), 0) / 5) * 5
    const maxRor = Math.ceil(Math.max(...allPoints.map(p => p.ror).filter(Number.isFinite), 5) / 5) * 5
    const rorColor = theme === 'light' ? '#963955' : '#e08ba8'

    const X = (t: number) => padL + (t / maxT) * w
    const Y = (temp: number) => padT + h - ((temp - minTemp) / (maxTemp - minTemp)) * h
    const YR = (r: number) => padT + h - ((r - minRor) / (maxRor - minRor)) * h

    // 阶段色带
    const de = events.find(e => e.type === 'dryEnd')
    const fc = events.find(e => e.type === 'firstCrack')
    const drop = events.find(e => e.type === 'drop')
    const developmentStart = fc?.atSecond ?? (drop && developmentSeconds != null ? drop.atSecond - developmentSeconds : undefined)
    const bands: { from: number; to: number; color: string }[] = []
    if (de) bands.push({ from: 0, to: de.atSecond, color: C.signal })
    if (de && developmentStart != null && developmentStart >= de.atSecond) bands.push({ from: de.atSecond, to: developmentStart, color: C.amber })
    if (drop && developmentStart != null) bands.push({ from: developmentStart, to: drop.atSecond, color: rorColor })
    bands.forEach(b => {
      ctx.setFillStyle(b.color)
      ctx.setGlobalAlpha(0.1)
      ctx.fillRect(X(b.from), padT, Math.max(1, X(b.to) - X(b.from)), h)
      ctx.setGlobalAlpha(1)
    })

    // 网格与刻度
    ctx.setStrokeStyle(C.line)
    ctx.setLineWidth(1)
    for (let i = 0; i <= 4; i++) {
      const y = padT + (h / 4) * i
      ctx.beginPath()
      ctx.moveTo(padL, y)
      ctx.lineTo(padL + w, y)
      ctx.stroke()
    }
    ctx.setFontSize(10)
    ctx.setFillStyle(C.signal)
    ctx.fillText('温度 (°C)', 4, 14)
    ctx.setFillStyle(rorColor)
    ctx.fillText('升温率 (°C/min)', width - 92, 14)
    for (let i = 0; i <= 4; i++) {
      const v = maxTemp - (maxTemp - minTemp) * i / 4
      ctx.setFillStyle(C.signal)
      ctx.fillText(`${Math.round(v)}°`, 4, padT + (h / 4) * i + 3)
      const r = maxRor - (maxRor - minRor) * i / 4
      ctx.setFillStyle(rorColor)
      ctx.fillText(`${r.toFixed(0)}`, padL + w + 6, padT + (h / 4) * i + 3)
    }
    if (minRor < 0) {
      ctx.setStrokeStyle(rorColor)
      ctx.setGlobalAlpha(0.6)
      ctx.setLineDash([3, 3], 0)
      ctx.beginPath()
      ctx.moveTo(padL, YR(0))
      ctx.lineTo(padL + w, YR(0))
      ctx.stroke()
      ctx.setLineDash([], 0)
      ctx.setGlobalAlpha(1)
      ctx.fillText('0', padL + w + 6, YR(0) + 3)
    }
    ctx.setFillStyle(C.textDim)
    for (let i = 0; i <= 4; i++) {
      const t = (maxT / 4) * i
      const seconds = Math.round(t)
      ctx.fillText(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`, X(t) - 11, height - 10)
    }

    // 叠加批次（先画）
    overlays.forEach(o => {
      if (!o.points.length) return
      ctx.setStrokeStyle(o.color || C.textDim)
      ctx.setLineWidth(1.5)
      ctx.setLineDash([4, 4], 0)
      ctx.setGlobalAlpha(0.75)
      ctx.beginPath()
      o.points.forEach((p, i) => {
        if (i === 0) ctx.moveTo(X(p.t), Y(p.bt))
        else ctx.lineTo(X(p.t), Y(p.bt))
      })
      ctx.stroke()
      ctx.setLineDash([], 0)
      ctx.setGlobalAlpha(1)
    })

    // ET 环境温
    ctx.setStrokeStyle(C.amber)
    ctx.setLineWidth(1)
    ctx.setGlobalAlpha(0.75)
    ctx.beginPath()
    points.forEach((p, i) => {
      if (!Number.isFinite(p.et)) return
      if (i === 0) ctx.moveTo(X(p.t), Y(p.et))
      else ctx.lineTo(X(p.t), Y(p.et))
    })
    ctx.stroke()
    ctx.setGlobalAlpha(1)

    // RoR 升温率（副轴）
    ctx.setStrokeStyle(rorColor)
    ctx.setLineWidth(1.5)
    ctx.setLineDash([5, 3], 0)
    ctx.setGlobalAlpha(0.85)
    ctx.beginPath()
    points.forEach((p, i) => {
      if (!Number.isFinite(p.ror)) return
      if (i === 0) ctx.moveTo(X(p.t), YR(p.ror))
      else ctx.lineTo(X(p.t), YR(p.ror))
    })
    ctx.stroke()
    ctx.setLineDash([], 0)
    ctx.setGlobalAlpha(1)

    // BT 豆温（主曲线）
    ctx.setStrokeStyle(C.signal)
    ctx.setLineWidth(2)
    ctx.beginPath()
    points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(X(p.t), Y(p.bt))
      else ctx.lineTo(X(p.t), Y(p.bt))
    })
    ctx.stroke()

    // 标签分四行避让，新增节点同时标出录入温度的位置。
    ctx.setFontSize(10)
    const labelEnds = [-Infinity, -Infinity, -Infinity, -Infinity]
    ;[...events].sort((a, b) => a.atSecond - b.atSecond).forEach(e => {
      const x = X(e.atSecond)
      ctx.setStrokeStyle(C.lineStrong)
      ctx.setLineWidth(1)
      ctx.setLineDash([2, 3], 0)
      ctx.beginPath()
      ctx.moveTo(x, padT)
      ctx.lineTo(x, padT + h)
      ctx.stroke()
      ctx.setLineDash([], 0)
      ctx.setFillStyle(C.signal)
      ctx.beginPath()
      ctx.arc(x, Y(e.temperature), 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.setFillStyle(C.textDim)
      const label = ROAST_EVENT_LABELS[e.type]
      const labelWidth = label.length * 10
      const labelX = Math.max(padL, Math.min(x - labelWidth / 2, padL + w - labelWidth))
      const available = labelEnds.findIndex(end => end + 5 <= labelX)
      const lane = available >= 0 ? available : labelEnds.indexOf(Math.min(...labelEnds))
      labelEnds[lane] = labelX + labelWidth
      ctx.fillText(label, labelX, 28 + lane * 14)
    })

    ctx.draw()
    return true
  }

  drawRef.current = draw

  useEffect(() => {
    let tries = 0
    let handle: number | undefined
    const attempt = () => {
      if (drawRef.current()) return
      if (tries++ > 30) return
      handle =
        typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame(attempt)
          : (setTimeout(attempt, 16) as unknown as number)
    }
    attempt()
    return () => {
      if (handle === undefined) return
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle)
      else clearTimeout(handle as unknown as ReturnType<typeof setTimeout>)
    }
  })

  if (!points.length) {
    return (
      <view className="curve-chart curve-chart--empty">
        <text className="mute">暂无烘焙曲线数据</text>
      </view>
    )
  }

  return (
    <view className="curve-chart">
      <Canvas
        canvasId={canvasId}
        id={canvasId}
        style={{ width: `${width}px`, height: `${height}px` }}
      />
    </view>
  )
}
