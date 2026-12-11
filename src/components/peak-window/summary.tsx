import { View, Text, Button } from '@tarojs/components'
import { peakDates, restStageInfo, type PeakWindow } from '../../domain/rest'

import './index.scss'

const LABELS = {
  resting: '养豆中', peak: '赏味期', fading: '赏味期已过', unknown: '烘焙日期未知'
}

export default function PeakWindowSummary({ name, batchNo, subtitle, date, window, expanded = true, onToggle, onBrew, onDetails, detailLabel = '豆子详情' }: {
  name: string
  batchNo?: string
  subtitle?: string
  date?: string | null
  window: PeakWindow
  expanded?: boolean
  onToggle?: () => void
  onBrew?: () => void
  onDetails?: () => void
  detailLabel?: string
}) {
  const { stage, days, roastDate } = restStageInfo(date, undefined, window)
  const range = peakDates(date, window)
  const limit = window.endDay + Math.max(7, Math.ceil(window.endDay / 4))
  const position = (day: number) => Math.min(100, Math.max(0, day / limit * 100)) + '%'
  const title = (
    <>
      <View className="peak-summary__identity">
        <Text className="peak-summary__name">{name}</Text>
        {batchNo && <Text className="peak-summary__batch">炉次 {batchNo}</Text>}
        {subtitle && <Text className="peak-summary__batch">{subtitle}</Text>}
      </View>
      <View className="peak-summary__status">
        <Text className={`peak-summary__chip peak-summary__chip--${stage}`}>{LABELS[stage]}</Text>
        {days != null && days >= 0 && <Text className="peak-summary__day">第 {days} 天</Text>}
      </View>
    </>
  )
  return (
    <View className={`peak-summary${expanded ? ' peak-summary--expanded' : ''}`}>
      {onToggle ? (
        <Button className="peak-summary__head" aria-expanded={expanded} onClick={onToggle}>
          {title}<View className="peak-summary__arrow" ariaHidden />
        </Button>
      ) : <View className="peak-summary__head">{title}</View>}
      {expanded && (
        <View className="peak-summary__body">
          <View className="peak-summary__row"><Text>烘焙日期</Text><Text>{roastDate ?? '待补充'}</Text></View>
          <View className="peak-summary__row">
            <Text>最佳赏味期</Text>
            <Text className="signal">{range ? `${range.start} 至 ${range.end}` : `烘焙后第 ${window.startDay}–${window.endDay} 天`}</Text>
          </View>
          {range && days != null && (
            <>
              <View className="peak-summary__track" role="img" aria-label={`烘焙后第 ${days} 天，${LABELS[stage]}`}>
                <View className="peak-summary__rest-fill" style={{ width: position(window.startDay) }} />
                <View className="peak-summary__peak-fill" style={{ left: position(window.startDay), width: position(window.endDay - window.startDay + 1) }} />
                <View className="peak-summary__pointer" style={{ left: position(days) }} />
              </View>
              <View className="peak-summary__legend"><Text>养豆中</Text><Text>赏味期</Text><Text>赏味期已过</Text></View>
            </>
          )}
          {(onDetails || onBrew) && (
            <View className="peak-summary__actions">
              {onDetails && <Button className="btn btn--ghost" onClick={onDetails}>{detailLabel}</Button>}
              {onBrew && <Button className="btn btn--primary" onClick={onBrew}>冲一杯</Button>}
            </View>
          )}
        </View>
      )}
    </View>
  )
}
