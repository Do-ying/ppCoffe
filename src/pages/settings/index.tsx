import Taro from '@tarojs/taro'
import { Checkbox, CheckboxGroup, Label, View, Text } from '@tarojs/components'
import {
  THEME_MODE_HINTS,
  THEME_MODE_LABELS,
  useResolvedTheme,
  useTheme,
  type ThemeMode
} from '../../store/useTheme'
import { BREW_METHOD_CHOICES } from '../../domain/methods'
import { useQuickMethods } from '../../store/useQuickMethods'
import { chartPalette } from '../../styles/colors'
import BackBar from '../../components/back-bar'
import PeakWindowEditor from '../../components/peak-window'
import { isBrowserMode } from '../../services'

import './index.scss'

const MODES: ThemeMode[] = ['dark', 'light', 'auto']
const VERSION = '0.1.0'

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
  const checkboxColor = chartPalette(theme).signal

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
    <View className={`page ${themeClass}`}>
      <BackBar fallback="/pages/home/index" />
      <View className="page__header">
        <Text className="eyebrow">SETTINGS</Text>
        <Text className="page__title">设置</Text>
      </View>

      <View className="page__body">
        {/* 外观 */}
        <View className="block">
          <Text className="section-title">外观</Text>
          <View className="theme-picker">
            {MODES.map(m => (
              <View
                key={m}
                className={mode === m ? 'theme-opt theme-opt--active' : 'theme-opt'}
                onClick={() => setMode(m)}
              >
                <Text className="theme-opt__label">{THEME_MODE_LABELS[m]}</Text>
                <Text className="theme-opt__hint">{THEME_MODE_HINTS[m]}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="block">
          <Text className="section-title">快速记录</Text>
          <Text className="block__hint dim">勾选要在首页显示的冲煮方式</Text>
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
        </View>

        <View className="block">
          <Text className="section-title">默认赏味期</Text>
          <PeakWindowEditor />
        </View>

        <View className="block">
          <View className="panel data-row" onClick={() => Taro.navigateTo({ url: '/pages/brew/recipe/index' })}>
            <Text className="data-row__label">冲煮方案</Text>
            <Text className="signal">管理方案 ›</Text>
          </View>
        </View>

        {isBrowserMode && <View className="block">
          <Text className="section-title">本机数据</Text>
          <Text className="block__hint dim">换手机或清理网站数据前，可导出记录和照片。</Text>
          <View className="panel panel--flush">
            <View className="data-row" onClick={() => void backup()}><Text>导出备份</Text><Text className="signal">›</Text></View>
            <View className="data-row" onClick={() => pickBackup(file => void restore(file))}><Text>恢复备份</Text><Text className="signal">›</Text></View>
          </View>
        </View>}

        {/* 版本 */}
        <View className="block">
          <View className="panel">
            <View className="data-row">
              <Text className="data-row__label">版本</Text>
              <Text className="data-row__value">{isBrowserMode ? '网页本地版 · v0.1.0-8' : `v${VERSION}`}</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  )
}
