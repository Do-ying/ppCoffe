import ActionBar from '../../../components/action-bar'
import { useState } from 'react'
import { Button, Input, Text, View } from '@tarojs/components'
import { catalogKey, catalogNames, sameCatalogName, type BeanPreset } from '../../../domain/beanPresets'

export interface CatalogOption {
  value: string
  names: readonly string[]
  details?: readonly string[]
}

export default function CatalogPicker({ label, options, value, location, allowManual, onCancel, onConfirm }: {
  label: string
  options: CatalogOption[]
  value?: string
  location?: string
  allowManual: boolean
  onCancel: () => void
  onConfirm: (value: string) => void
}) {
  const [query, setQuery] = useState('')
  const [choice, setChoice] = useState(options.find(option => sameCatalogName(option.value, value))?.value ?? '')
  const [manual, setManual] = useState(false)
  const [manualValue, setManualValue] = useState('')
  const search = catalogKey(query)
  const visible = options.filter(option => [...option.names, ...(option.details ?? [])].some(name => catalogKey(name).includes(search)))
  const selected = manual ? manualValue.trim() : (visible.some(option => option.value === choice) ? choice : '')

  return (
    <>
      <View className="page__header">
        <Button className="catalog-back" onClick={onCancel}>‹ 返回编辑</Button>
        <Text className="page__title">{allowManual ? `选择${label}` : label}</Text>
      </View>
      <View className="page__body catalog-picker">
        {location && <Text className="catalog-location">{location}</Text>}
        <Input className="form__input catalog-search" placeholder={`搜索${label}`} value={query} onInput={event => setQuery(event.detail.value)} />
        <Text className="catalog-search__hint">支持中文、原名和别名</Text>
        {visible.length > 0 ? (
          <View className="catalog-results" ariaRole="radiogroup" ariaLabel={label}>
            {visible.map(option => (
              <Button
                key={option.value}
                className={`catalog-result${choice === option.value && !manual ? ' catalog-result--chosen' : ''}`}
                ariaRole="radio"
                ariaChecked={choice === option.value && !manual}
                onClick={() => { setChoice(option.value); setManual(false) }}
              >
                <View className="catalog-result__copy">
                  <Text className="catalog-result__name">{option.names[0]}</Text>
                  {option.names[1] && <Text className="catalog-result__english">{option.names[1]}</Text>}
                  {choice === option.value && !manual && option.details?.map(detail => (
                    <Text className="catalog-result__detail" key={detail}>{detail}</Text>
                  ))}
                </View>
                <Text className="catalog-check" ariaHidden>{choice === option.value && !manual ? '✓' : ''}</Text>
              </Button>
            ))}
          </View>
        ) : <View className="empty empty--inline">没有匹配的{label}</View>}
        {allowManual && (
          <View className="catalog-manual">
            <Button className="catalog-back" onClick={() => { setManual(true); setManualValue(query || value || '') }}>
              ＋ 手动填写{label}
            </Button>
            {manual && <Input className="form__input catalog-search" value={manualValue} onInput={event => setManualValue(event.detail.value)} />}
          </View>
        )}
        <ActionBar>
          <Button className={`btn btn--primary${selected ? '' : ' btn--disabled'}`} disabled={selected ? undefined : true} onClick={() => { if (selected) onConfirm(selected) }}>
            {allowManual ? `确认${label}` : '带入资料'}
          </Button>
        </ActionBar>
      </View>
    </>
  )
}

export function optionForPreset(value: string, preset: BeanPreset): CatalogOption {
  const { country, region, farm, variety } = preset.origin
  const ref = preset.reference
  const caption = [ref?.aliases[0], country, region, farm].filter(Boolean).join(' · ')
  return {
    value,
    names: [preset.name, caption, ...(ref?.aliases ?? []), ...catalogNames(country), ...catalogNames(region ?? ''),
      ...catalogNames(farm ?? ''), ...catalogNames(variety ?? '')],
    details: ref && [ref.family, `来源 / 选育地　${ref.breeding}`, ...(ref.producerNote ? [ref.producerNote] : [])]
  }
}

export const optionsForNames = (values: string[]): CatalogOption[] => {
  const seen = new Set<string>()
  return values.flatMap(value => {
    const names = catalogNames(value)
    const key = catalogKey(names[0])
    if (!key || seen.has(key)) return []
    seen.add(key)
    return [{ value, names }]
  })
}
