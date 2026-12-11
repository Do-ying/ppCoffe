import { View } from '@tarojs/components'
import { useFlavorCatalog } from '../../store/useFlavorCatalog'
import { flavorChoiceLabel, flavorChoiceColor, type FlavorChoice } from '../../domain/flavor'
import FlavorChip from '../flavor-chip'
import './index.scss'

export default function FlavorTags({ items, onRemove, disabled, compact }: {
  items: FlavorChoice[]
  onRemove?: (item: FlavorChoice) => void
  disabled?: boolean
  compact?: boolean
}) {
  const { categories } = useFlavorCatalog()
  return <View className={compact ? 'flavor-tags flavor-tags--compact' : 'flavor-tags'}>
    {items.map(item => <FlavorChip key={item.id} label={flavorChoiceLabel(item, categories)} color={flavorChoiceColor(item, categories)}
      disabled={disabled} onRemove={onRemove ? () => onRemove(item) : undefined} />)}
  </View>
}
