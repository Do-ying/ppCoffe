import ActionBar from '../action-bar'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Input, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { usePeakWindows } from '../../store/usePeakWindows'
import { api } from '../../services'
import type { RoastBatch } from '../../domain/types'

import './index.scss'

export default function PeakWindowEditor({ beanId, roastBatch, onSaved }: { beanId?: string; roastBatch?: RoastBatch; onSaved?: () => void }) {
  const defaultWindow = usePeakWindows(state => state.defaultWindow)
  const beanOverride = usePeakWindows(state => beanId ? state.beanWindows[beanId] : undefined)
  const override = roastBatch ? roastBatch.peakWindow : beanOverride
  const saveWindow = usePeakWindows(state => state.saveWindow)
  const cache = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [custom, setCustom] = useState(!(beanId || roastBatch) || !!override)
  const [start, setStart] = useState(String((override ?? defaultWindow).startDay))
  const [end, setEnd] = useState(String((override ?? defaultWindow).endDay))

  const save = async () => {
    if (saving) return
    const startDay = Number(start)
    const endDay = Number(end)
    if (custom && (!/^\d+$/.test(start) || !/^\d+$/.test(end) ||
      !Number.isSafeInteger(startDay) || !Number.isSafeInteger(endDay) || endDay < startDay)) {
      void Taro.showToast({ title: '请输入有效天数，结束日不得早于开始日', icon: 'none' })
      return
    }
    setSaving(true)
    try {
      if (roastBatch) {
        if (!roastBatch.completed) throw new Error('完成烘焙后才能设置赏味期')
        const saved = await api.updateRoast(roastBatch.id, { peakWindow: custom ? { startDay, endDay } : null })
        cache.setQueryData(['roast', roastBatch.id], saved)
        for (const key of [['roasts'], ['beanRoasts', roastBatch.beanId], ['summary']]) {
          void cache.invalidateQueries({ queryKey: key })
        }
      } else saveWindow(custom ? { startDay, endDay } : undefined, beanId)
      void Taro.showToast({ title: '赏味期已保存', icon: 'success' })
      onSaved?.()
    } catch {
      void Taro.showToast({ title: '未能保存赏味期设置', icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <View className="peak-editor">
      {(beanId || roastBatch) && (
        <View className="peak-editor__modes">
          <Button className={custom ? '' : 'peak-editor__active'} aria-pressed={!custom} onClick={() => setCustom(false)}>
            <View><Text>沿用默认</Text><Text className="peak-editor__mode-detail">Use Default · 第 {defaultWindow.startDay}–{defaultWindow.endDay} 天</Text></View>
            <Text className="peak-editor__choice">{custom ? '○' : '✓'}</Text>
          </Button>
          <Button className={custom ? 'peak-editor__active' : ''} aria-pressed={custom} onClick={() => setCustom(true)}>
            <View><Text>{roastBatch ? '此炉单独设置' : '此豆单独设置'}</Text><Text className="peak-editor__mode-detail">{roastBatch ? 'Custom for This Roast' : 'Custom for This Lot'}</Text></View>
            <Text className="peak-editor__choice">{custom ? '✓' : '○'}</Text>
          </Button>
        </View>
      )}
      {custom && (
        <View className="peak-editor__fields">
          <View className="peak-editor__row">
            <Text>开始日 <Text className="peak-editor__english">Start Day</Text></Text>
            <Text>第</Text>
            <Input type="number" className="peak-editor__input" ariaLabel="开始日" value={start} onInput={e => setStart(e.detail.value)} />
            <Text>天</Text>
          </View>
          <View className="peak-editor__row">
            <Text>结束日 <Text className="peak-editor__english">End Day</Text></Text>
            <Text>第</Text>
            <Input type="number" className="peak-editor__input" ariaLabel="结束日" value={end} onInput={e => setEnd(e.detail.value)} />
            <Text>天</Text>
          </View>
        </View>
      )}
      <Text className="peak-editor__hint dim">烘焙当天为第 0 天。</Text>
      <ActionBar><Button className="btn btn--primary peak-editor__save" disabled={saving} onClick={() => void save()}>{saving ? '保存中…' : roastBatch ? '保存本炉赏味期' : beanId ? '保存豆子设置' : '保存默认设置'}</Button></ActionBar>
    </View>
  )
}
