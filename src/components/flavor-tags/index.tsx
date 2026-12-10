import { View } from '@tarojs/components'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../services'
import { FLAVOR_CATEGORIES, flavorColor, type FlavorChoice } from '../../domain/flavor'
import FlavorChip from '../flavor-chip'
import './index.scss'

export default function FlavorTags({ items, onRemove, disabled, compact }: {
  items: FlavorChoice[]
  onRemove?: (item: FlavorChoice) => void
  disabled?: boolean
  compact?: boolean
}) {
  const { data } = useQuery({ queryKey: ['flavor-wheel'], queryFn: api.flavorWheel })
  const categories = data?.categories?.length ? data.categories : FLAVOR_CATEGORIES
  return <View className={compact ? 'flavor-tags flavor-tags--compact' : 'flavor-tags'}>
    {items.map(item => <FlavorChip key={item.id} label={item.label} color={flavorColor(categories.find(cat => cat.id === item.category) ?? { id: item.category, color: '#95959b' })}
      disabled={disabled} onRemove={onRemove ? () => onRemove(item) : undefined} />)}
  </View>
}
