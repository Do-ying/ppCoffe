import ActionBar from '../action-bar'
import { useState } from 'react'
import { Button, Input, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { usePeakWindows } from '../../store/usePeakWindows'

import './index.scss'

export default function PeakWindowEditor({ beanId, onSaved }: { beanId?: string; onSaved?: () => void }) {
  const defaultWindow = usePeakWindows(state => state.defaultWindow)
  const override = usePeakWindows(state => beanId ? state.beanWindows[beanId] : undefined)
  const saveWindow = usePeakWindows(state => state.saveWindow)
  const [custom, setCustom] = useState(!beanId || !!override)
  const [start, setStart] = useState(String((override ?? defaultWindow).startDay))
  const [end, setEnd] = useState(String((override ?? defaultWindow).endDay))

  const save = () => {
    const startDay = Number(start)
    const endDay = Number(end)
    if (custom && (!/^\d+$/.test(start) || !/^\d+$/.test(end) ||
      !Number.isSafeInteger(startDay) || !Number.isSafeInteger(endDay) || endDay < startDay)) {
      void Taro.showToast({ title: '请输入有效天数，结束日不得早于开始日', icon: 'none' })
      return
    }
    try {
      saveWindow(custom ? { startDay, endDay } : undefined, beanId)
      void Taro.showToast({ title: '赏味期已保存', icon: 'success' })
      onSaved?.()
    } catch {
      void Taro.showToast({ title: '未能保存赏味期设置', icon: 'none' })
    }
  }

  return (
    <View className="peak-editor">
      {beanId && (
        <View className="peak-editor__modes">
          <Button className={custom ? '' : 'peak-editor__active'} aria-pressed={!custom} onClick={() => setCustom(false)}>
            <View><Text>沿用默认</Text><Text className="peak-editor__mode-detail">Use Default · 第 {defaultWindow.startDay}–{defaultWindow.endDay} 天</Text></View>
            <Text className="peak-editor__choice">{custom ? '○' : '✓'}</Text>
          </Button>
          <Button className={custom ? 'peak-editor__active' : ''} aria-pressed={custom} onClick={() => setCustom(true)}>
            <View><Text>此豆单独设置</Text><Text className="peak-editor__mode-detail">Custom for This Lot</Text></View>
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
      <ActionBar><Button className="btn btn--primary peak-editor__save" onClick={save}>{beanId ? '保存豆子设置' : '保存默认设置'}</Button></ActionBar>
    </View>
  )
}
