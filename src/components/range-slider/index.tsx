import type { CSSProperties } from 'react'
import { Slider } from '@tarojs/components'
import { useTheme } from '../../store/useTheme'
import { chartPalette } from '../../styles/colors'
import './index.scss'

interface Props {
  label: string
  className: string
  min: number
  max: number
  value: number
  onChange: (value: number) => void
}

export default function RangeSlider({ label, className, min, max, value, onChange }: Props) {
  const theme = useTheme(state => state.resolved)
  const palette = chartPalette(theme)
  const clamped = Math.max(min, Math.min(max, Number.isFinite(value) ? value : min))
  const position = ((clamped - min) / (max - min)) * 100

  if (process.env.TARO_ENV === 'h5') {
    return (
      <input
        className={`range-slider ${className}`}
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={1}
        value={clamped}
        style={{ '--range-position': `${position}%` } as CSSProperties}
        onInput={event => onChange(event.currentTarget.valueAsNumber)}
      />
    )
  }

  return (
    <Slider className={className} ariaLabel={label} min={min} max={max} step={1} value={clamped}
      activeColor={palette.signal} backgroundColor={palette.lineStrong}
      blockColor={palette.signal} blockSize={28}
      onChanging={event => onChange(event.detail.value)}
      onChange={event => onChange(event.detail.value)} />
  )
}
