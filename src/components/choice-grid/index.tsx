import { Button, Text, View } from '@tarojs/components'
import './index.scss'

interface ChoiceGridProps<Value extends string> {
  label: string
  value?: Value | null
  options: readonly { value: Value; label: string; hint?: string }[]
  onChange: (value: NoInfer<Value>) => void
  singleColumn?: boolean
}

export default function ChoiceGrid<Value extends string>({
  label, value, options, onChange, singleColumn
}: ChoiceGridProps<Value>) {
  return (
    <View className={singleColumn ? 'choice-grid choice-grid--single' : 'choice-grid'} ariaRole="radiogroup" ariaLabel={label}>
      {options.map(option => (
        <Button key={option.value}
          className={`choice-grid__option${option.value === value ? ' choice-grid__option--selected' : ''}`}
          ariaRole="radio" ariaChecked={option.value === value}
          onClick={() => onChange(option.value)}>
          <Text>{option.label}</Text>
          {option.hint && <Text className="choice-grid__hint">{option.hint}</Text>}
        </Button>
      ))}
    </View>
  )
}
