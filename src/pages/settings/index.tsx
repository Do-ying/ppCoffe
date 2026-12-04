import { Checkbox, CheckboxGroup, Label, View, Text } from '@tarojs/components'
import {
  THEME_MODE_HINTS,
  THEME_MODE_LABELS,
  useResolvedTheme,
  useTheme,
  type ThemeMode
} from '../../store/useTheme'
import { BREW_METHODS } from '../../domain/methods'
import { useQuickMethods } from '../../store/useQuickMethods'
import { chartPalette } from '../../styles/colors'
import BackBar from '../../components/back-bar'
import PeakWindowEditor from '../../components/peak-window'

import './index.scss'

const MODES: ThemeMode[] = ['dark', 'light', 'auto']
const VERSION = '0.1.0'

export default function SettingsPage() {
  const { theme, themeClass } = useResolvedTheme()
  const mode = useTheme(s => s.mode)
  const setMode = useTheme(s => s.setMode)
  const methodIds = useQuickMethods(s => s.methodIds)
  const setMethodIds = useQuickMethods(s => s.setMethodIds)
  const checkboxColor = chartPalette(theme).signal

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
            {BREW_METHODS.map(method => {
              const [name, variant] = method.name.split(' · ')
              const checked = methodIds.includes(method.id)
              const checkboxId = `quick-method-${method.id}`
              return (
                <Label key={method.id} for={checkboxId} className="quick-method-picker__label">
                  <View className={checked ? 'quick-method-option quick-method-option--checked' : 'quick-method-option'}>
                    <Checkbox id={checkboxId} value={method.id} checked={checked} color={checkboxColor} />
                    <Text>
                      {name}
                      {variant && <Text className="quick-method-option__variant"> {variant}</Text>}
                    </Text>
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

        {/* 版本 */}
        <View className="block">
          <View className="panel">
            <View className="data-row">
              <Text className="data-row__label">版本</Text>
              <Text className="data-row__value">v{VERSION}</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  )
}
