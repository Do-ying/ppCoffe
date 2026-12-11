import { useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import type { Bean, RoastBatch } from '../../domain/types'
import { usePeakWindows } from '../../store/usePeakWindows'
import PeakWindowEditor from './index'
import PeakWindowSummary from './summary'

/** 成品豆按豆子设置，生豆只接受已完成的具体炉次。 */
export default function PeakWindowCard({ bean, roastBatch, initialExpanded = true, expanded: open, onToggle, onBrew }: {
  bean: Bean
  roastBatch?: RoastBatch
  initialExpanded?: boolean
  expanded?: boolean
  onToggle?: () => void
  onBrew?: () => void
}) {
  const defaultWindow = usePeakWindows(state => state.defaultWindow)
  const beanWindow = usePeakWindows(state => state.beanWindows[bean.id])
  const [localExpanded, setExpanded] = useState(initialExpanded)
  const expanded = open ?? localExpanded
  const [editing, setEditing] = useState(false)
  if (bean.kind !== 'purchased_roasted' && !(bean.kind === 'green' && roastBatch?.completed && roastBatch.beanId === bean.id)) return null
  const override = bean.kind === 'green' ? roastBatch?.peakWindow : beanWindow
  const window = override ?? defaultWindow
  return <View className="peak-card">
    <PeakWindowSummary name={roastBatch ? roastBatch.batchNo : bean.name}
      date={roastBatch ? roastBatch.roastDate : bean.roastDate} window={window}
      expanded={expanded} onToggle={() => { if (onToggle) onToggle(); else setExpanded(value => !value); setEditing(false) }} onBrew={onBrew} />
    {expanded && <View className="peak-card__setting">
      <View className="peak-card__setting-row">
        <View className="peak-card__copy">
          <Text className="peak-card__title">{roastBatch ? '本炉赏味期' : '赏味期设置'}</Text>
          <Text className="dim peak-card__value">第 {window.startDay}–{window.endDay} 天 · {override ? roastBatch ? '此炉单独设置' : '此豆单独设置' : '沿用默认'}</Text>
        </View>
        <Button className="btn btn--ghost peak-card__edit" aria-expanded={editing}
          onClick={() => setEditing(value => !value)}>{editing ? '收起' : '修改'}</Button>
      </View>
      {editing && <PeakWindowEditor beanId={roastBatch ? undefined : bean.id} roastBatch={roastBatch} onSaved={() => setEditing(false)} />}
    </View>}
  </View>
}
