import { useEffect, useMemo, useState } from 'react'
import { Button, Input, Picker, Text, View } from '@tarojs/components'
import './index.scss'

export function NumberControl({ label, value, onChange, unit, step = 1, min = 0, max = 10000, disabled = false, presets = [] }: {
  label: string
  value: number
  onChange: (value: number) => void
  unit?: string
  step?: number
  min?: number
  max?: number
  disabled?: boolean
  presets?: number[]
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = (next: number) => {
    if (!Number.isFinite(next)) { setText(String(value)); return }
    const clamped = Math.max(min, Math.min(max, Number(next.toFixed(3))))
    setText(String(clamped))
    onChange(clamped)
  }
  const edit = (next: string) => {
    if (!/^\d*\.?\d*$/.test(next)) return
    setText(next)
    if (next && Number.isFinite(Number(next))) onChange(Number(next))
  }
  return <View className="number-control">
    <View className="number-control__stepper">
      <Button className="number-control__step" style={{ color: 'var(--text)' }} ariaLabel={`减少${label}`} disabled={disabled || value <= min} onClick={() => commit(value - step)}>
        <View className="number-control__minus" ariaHidden />
      </Button>
      <View className="number-control__value">
        {process.env.TARO_ENV === 'h5' ? <input className="number-control__input" aria-label={label} inputMode="decimal"
          value={text} disabled={disabled} onChange={event => edit(event.currentTarget.value)} onBlur={() => commit(text ? Number(text) : value)} />
          : <Input type="digit" ariaLabel={label} value={text} disabled={disabled} onInput={event => edit(event.detail.value)}
            onBlur={() => commit(text ? Number(text) : value)} />}
        {unit && <Text className="number-control__unit">{unit}</Text>}
      </View>
      <Button className="number-control__step" style={{ color: 'var(--text)' }} ariaLabel={`增加${label}`} disabled={disabled || value >= max} onClick={() => commit(value + step)}>
        <View className="number-control__plus" ariaHidden />
      </Button>
    </View>
    {!!presets.length && <View className="number-control__presets">
      {presets.filter(preset => preset >= min && preset <= max).map(preset => <Button key={preset}
        className={value === preset ? 'number-control__preset number-control__preset--selected' : 'number-control__preset'} disabled={disabled}
        style={{ color: value === preset ? 'var(--signal)' : 'var(--text-dim)' }}
        onClick={() => commit(preset)}>{preset}{unit}</Button>)}
    </View>}
  </View>
}

/** 将时长作为秒保存，界面按时、分、秒滚动选择。 */
export function DurationControl({ label, value, onChange, min = 0, max = 3599, disabled = false }: {
  label: string
  value: number
  onChange: (seconds: number) => void
  min?: number
  max?: number
  disabled?: boolean
}) {
  const hours = max > 3600
  const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  const range = useMemo(() => [
    ...(hours ? [Array.from({ length: Math.floor(max / 3600) + 1 }, (_, i) => `${i} 时`)] : []),
    Array.from({ length: hours ? 60 : Math.floor(max / 60) + 1 }, (_, i) => `${i} 分`),
    Array.from({ length: 60 }, (_, i) => `${i} 秒`)
  ], [hours, max])
  const position = [...(hours ? [Math.floor(seconds / 3600)] : []), hours ? Math.floor(seconds / 60) % 60 : Math.floor(seconds / 60), seconds % 60]
  return <Picker className="duration-control" mode="multiSelector" range={range} value={position} disabled={disabled}
    onChange={event => {
      const values = event.detail.value.map(Number)
      const selected = hours ? values[0] * 3600 + values[1] * 60 + values[2] : values[0] * 60 + values[1]
      onChange(Math.max(min, Math.min(max, selected)))
    }}>
    <View className="duration-control__value" ariaRole="button" ariaLabel={`选择${label}`}>
      <Text>{hours ? `${Math.floor(seconds / 3600)} 时 ` : ''}{hours ? Math.floor(seconds / 60) % 60 : Math.floor(seconds / 60)} 分 {String(seconds % 60).padStart(2, '0')} 秒</Text>
      <View className="duration-control__chevron" ariaHidden />
    </View>
  </Picker>
}
