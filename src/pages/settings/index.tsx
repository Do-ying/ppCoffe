import Taro from '@tarojs/taro'
import { useState } from 'react'
import { version } from '../../../package.json'
import { Button, Checkbox, CheckboxGroup, Label, Switch, View, Text } from '@tarojs/components'
import {
  THEME_MODE_LABELS,
  useResolvedTheme,
  useTheme,
  type ThemeMode
} from '../../store/useTheme'
import { BREW_METHOD_CHOICES } from '../../domain/methods'
import { useQuickMethods } from '../../store/useQuickMethods'
import { useRoasting } from '../../store/useRoasting'
import { usePeakWindows } from '../../store/usePeakWindows'
import { chartPalette } from '../../styles/colors'
import BackBar from '../../components/back-bar'
import PeakWindowEditor from '../../components/peak-window'
import { isBrowserMode } from '../../services'

import './index.scss'

const MODES: ThemeMode[] = ['dark', 'light', 'auto']

function pickBackup(restore: (file: File) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.oncancel = () => input.remove()
  input.onchange = () => {
    const file = input.files?.[0]
    input.remove()
    if (file) restore(file)
  }
  input.hidden = true
  document.body.appendChild(input)
  input.click()
}

export default function SettingsPage() {
  const { theme, themeClass } = useResolvedTheme()
  const mode = useTheme(s => s.mode)
  const setMode = useTheme(s => s.setMode)
  const methodIds = useQuickMethods(s => s.methodIds)
  const setMethodIds = useQuickMethods(s => s.setMethodIds)
  const roastingEnabled = useRoasting(s => s.enabled)
  const setRoastingEnabled = useRoasting(s => s.setEnabled)
  const { startDay, endDay } = usePeakWindows(s => s.defaultWindow)
  const [editingPeakWindow, setEditingPeakWindow] = useState(false)
  const switchColor = chartPalette(theme).signal
  const checkboxColor = chartPalette('light').signal

  const backup = async () => {
    try { await (await import('../../services/browserBackup')).downloadBrowserBackup() }
    catch { void Taro.showToast({ title: '备份导出失败', icon: 'none' }) }
  }

  const restore = async (file: File) => {
    try {
      const pending = await (await import('../../services/browserBackup')).readBrowserBackup(file)
      const confirm = await Taro.showModal({ title: '恢复备份',
        content: `将用备份中的 ${pending.data.beans.length} 支豆子和 ${pending.data.brews.length} 条冲煮记录替换这个网页 App 的当前数据。`,
        confirmText: '恢复' })
      if (!confirm.confirm) return
      await pending.apply()
      window.location.reload()
    } catch (error) {
      void Taro.showToast({ title: error instanceof Error ? error.message : '恢复备份失败', icon: 'none' })
    }
  }

  return (
    <View className={`page settings-page ${themeClass}`}>
      <BackBar fallback="/pages/home/index" />
      <View className="page__header">
        <Text className="page__title">设置</Text>
      </View>

      <View className="page__body">
        {/* 外观 */}
        <View className="block">
          <Text className="section-title">外观</Text>
          <View className="theme-picker" ariaRole="radiogroup" ariaLabel="外观">
            {MODES.map(m => (
              <Button
                key={m}
                className={mode === m ? 'theme-opt theme-opt--active' : 'theme-opt'}
                ariaRole="radio"
                ariaChecked={mode === m}
                onClick={() => setMode(m)}
              >
                {THEME_MODE_LABELS[m]}
              </Button>
            ))}
          </View>
        </View>

        <View className="block">
          <Text className="section-title">豆仓</Text>
          <View className="panel panel--flush settings-group">
            <Label className="settings-switch" for="enable-roasting">
              <View className="settings-row">
                <View className="settings-row__copy">
                  <Text>烘豆功能</Text>
                  <Text className="settings-row__hint">{roastingEnabled ? '可以添加生豆并记录烘焙批次' : '新增豆子默认按成品豆录入'}</Text>
                </View>
                <Switch className="settings-switch__control"
                  id={process.env.TARO_ENV === 'h5' ? undefined : 'enable-roasting'}
                  nativeProps={{ id: 'enable-roasting', role: 'switch', 'aria-label': '烘豆功能' }}
                  checked={roastingEnabled} color={switchColor} onChange={e => setRoastingEnabled(e.detail.value)} />
              </View>
            </Label>
            <Button className="settings-row" onClick={() => Taro.navigateTo({ url: '/pages/settings/flavors/index' })}>
              <Text>风味资料库</Text><Text className="settings-row__action">管理分类与风味 ›</Text>
            </Button>
            <Button className="settings-row" onClick={() => Taro.navigateTo({ url: '/pages/settings/bean-vision/index' })}>
              <Text>豆卡识别</Text>
              <Text className="settings-row__action">配置接口 ›</Text>
            </Button>
          </View>
        </View>

        <View className="block">
          <Text className="section-title">快速记录</Text>
          <Text className="block__hint dim">勾选要在「记录」页显示的冲煮方式</Text>
          <CheckboxGroup className="quick-method-picker" onChange={e => setMethodIds(e.detail.value)}>
            {BREW_METHOD_CHOICES.map(method => {
              const checked = methodIds.includes(method.id)
              const checkboxId = `quick-method-${method.id}`
              return (
                <Label key={method.id} for={checkboxId} className="quick-method-picker__label">
                  <View className={checked ? 'quick-method-option quick-method-option--checked' : 'quick-method-option'}>
                    <Checkbox id={checkboxId} value={method.id} checked={checked} color={checkboxColor} />
                    <Text>{method.name}</Text>
                  </View>
                </Label>
              )
            })}
          </CheckboxGroup>
          <View className="panel panel--flush settings-group">
            <Button className="settings-row" onClick={() => Taro.navigateTo({ url: '/pages/brew/recipe/index' })}>
              <Text>冲煮方案</Text>
              <Text className="settings-row__action">管理方案 ›</Text>
            </Button>
          </View>
        </View>

        <View className="block">
          <Text className="section-title">默认赏味期</Text>
          <View className="panel panel--flush settings-group">
            <Button className="settings-row" aria-expanded={editingPeakWindow}
              onClick={() => setEditingPeakWindow(current => !current)}>
              <Text>第 {startDay}–{endDay} 天</Text>
              <Text className="settings-row__action">{editingPeakWindow ? '收起' : '调整 ›'}</Text>
            </Button>
          </View>
          {editingPeakWindow && <PeakWindowEditor onSaved={() => setEditingPeakWindow(false)} />}
        </View>

        {isBrowserMode && <View className="block">
          <Text className="section-title">本机数据</Text>
          <Text className="block__hint dim">换手机或清理网站数据前，可导出记录和照片。</Text>
          <View className="panel panel--flush settings-group">
            <Button className="settings-row" onClick={() => void backup()}><Text>导出备份</Text><Text className="settings-row__action">›</Text></Button>
            <Button className="settings-row" onClick={() => pickBackup(file => void restore(file))}><Text>恢复备份</Text><Text className="settings-row__action">›</Text></Button>
          </View>
        </View>}

        {/* 版本 */}
        <View className="block">
          <View className="panel panel--flush settings-group">
            <View className="settings-row">
              <Text>版本</Text>
              <Text className="settings-row__action">{isBrowserMode ? `网页本地版 · v${version}` : `v${version}`}</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  )
}
