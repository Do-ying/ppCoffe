import ActionBar from '../action-bar'
import { useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import { calendarDate } from '../../domain/rest'

import './index.scss'

export function brewDateLabel(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return `${year} 年 ${month} 月 ${day} 日`
}

export default function BrewCalendar({ value, minimum, onCancel, onConfirm }: {
  value: string
  minimum?: string
  onCancel: () => void
  onConfirm: (date: string) => void
}) {
  const today = calendarDate(new Date())
  const [selected, setSelected] = useState(value)
  const [month, setMonth] = useState(() => new Date(value.slice(0, 7) + '-01T12:00:00'))
  const year = month.getFullYear()
  const monthIndex = month.getMonth()
  const firstWeekday = (month.getDay() + 6) % 7
  const days = new Date(year, monthIndex + 1, 0).getDate()
  const atLatestMonth = calendarDate(month).slice(0, 7) >= today.slice(0, 7)
  const atEarliestMonth = minimum != null && calendarDate(month).slice(0, 7) <= minimum.slice(0, 7)
  const allowed = (day: string) => day <= today && (minimum == null || day >= minimum)
  const move = (offset: number) => setMonth(new Date(year, monthIndex + offset, 1, 12))

  return (
    <View className="brew-calendar">
      <View className="brew-calendar__head">
        <Text>{year} 年 {monthIndex + 1} 月</Text>
        <View className="brew-calendar__nav">
          <Button aria-label="上个月" disabled={atEarliestMonth} onClick={() => move(-1)}>‹</Button>
          <Button aria-label="下个月" disabled={atLatestMonth} onClick={() => move(1)}>›</Button>
        </View>
      </View>
      <View className="brew-calendar__grid">
        {'一二三四五六日'.split('').map(label => <Text className="brew-calendar__weekday" key={label}>{label}</Text>)}
        {Array.from({ length: firstWeekday }, (_, i) => <View key={`blank-${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const day = calendarDate(new Date(year, monthIndex, i + 1, 12))
          return (
            <Button
              key={day}
              aria-label={brewDateLabel(day)}
              aria-pressed={day === selected}
              className={`brew-calendar__day${day === today ? ' brew-calendar__today' : ''}${day === selected ? ' brew-calendar__selected' : ''}`}
              disabled={!allowed(day)}
              onClick={() => setSelected(day)}
            >{i + 1}</Button>
          )
        })}
      </View>
      <ActionBar className="brew-calendar__actions">
        <Button disabled={!allowed(today)} onClick={() => {
          setSelected(today)
          setMonth(new Date(today.slice(0, 7) + '-01T12:00:00'))
        }}>返回今天</Button>
        <Button onClick={onCancel}>取消</Button>
        <Button className="signal" disabled={!allowed(selected)} onClick={() => onConfirm(selected)}>确认日期</Button>
      </ActionBar>
    </View>
  )
}
