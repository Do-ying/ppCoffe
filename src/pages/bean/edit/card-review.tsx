import { useFlavorCatalog } from '../../../store/useFlavorCatalog'
import { matchFlavorText } from '../../../domain/flavor'
import FlavorTags from '../../../components/flavor-tags'
import ActionBar from '../../../components/action-bar'
import { useState } from 'react'
import { Button, Checkbox, CheckboxGroup, Label, Text, View } from '@tarojs/components'
import { BEAN_CARD_FIELDS, type BeanCardReading } from '../../../domain/beanCard'

type CardField = keyof BeanCardReading

export default function BeanCardReview({ reading, display, current, color, onApply, onCancel }: {
  reading: BeanCardReading
  display: (field: CardField, value: NonNullable<BeanCardReading[CardField]>) => string
  current: Partial<Record<CardField, string>>
  color: string
  onApply: (reading: BeanCardReading) => void
  onCancel: () => void
}) {
  const { categories } = useFlavorCatalog()
  const fields = (Object.keys(BEAN_CARD_FIELDS) as CardField[]).filter(field => reading[field] !== undefined)
  const [selected, setSelected] = useState<string[]>(() => fields.filter(field =>
    field === 'flavors' || !current[field] || current[field] === display(field, reading[field]!)
  ))

  return (
    <>
      <View className="page__header">
        <Button className="catalog-back" onClick={onCancel}>‹ 返回编辑</Button>
        <Text className="page__title">核对豆卡识别结果</Text>
      </View>
      <View className="page__body catalog-picker">
        <Text className="catalog-search__hint">勾选要带入的字段。更换国家或产区会清空未带入的下级产地。</Text>
        <CheckboxGroup className="card-review__fields" onChange={event => setSelected(event.detail.value)}>
          {fields.map(field => {
            const value = display(field, reading[field]!)
            const existing = current[field]
            const fieldId = `bean-card-${field}`
            return (
              <Label className="card-review__field" key={field} for={fieldId}>
                <View className="card-review__row">
                  <Checkbox value={field} checked={selected.includes(field)} id={fieldId} color={color} />
                  <View className="card-review__value">
                    <Text className="card-review__label">{BEAN_CARD_FIELDS[field]}</Text>
                    <Text>{value}</Text>
                    {field === 'flavors' && <FlavorTags items={matchFlavorText(value, categories)} compact />}
                    {existing && existing !== value && <Text className="card-review__current">当前：{existing}</Text>}
                  </View>
                </View>
              </Label>
            )
          })}
        </CheckboxGroup>
        <ActionBar>
          <Button className={`btn btn--primary${selected.length ? '' : ' btn--disabled'}`}
            disabled={selected.length ? undefined : true}
            onClick={() => {
              if (selected.length) onApply(Object.fromEntries(fields.filter(field => selected.includes(field))
                .map(field => [field, reading[field]])))
            }}>带入已勾选资料</Button>
        </ActionBar>
      </View>
    </>
  )
}
