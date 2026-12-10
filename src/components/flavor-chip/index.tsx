import { Button, Text, View } from '@tarojs/components'
import './index.scss'

export default function FlavorChip({ label, color = '#95959b', selected, onClick, onRemove, disabled }: {
  label: string
  color?: string
  selected?: boolean
  onClick?: () => void
  onRemove?: () => void
  disabled?: boolean
}) {
  const style = { color: 'var(--text)', fontFamily: 'var(--font-sans)', backgroundColor: `${color}2B`, borderColor: selected ? color : 'transparent' }
  const content = <><View className="flavor-chip__dot" style={{ backgroundColor: color }} /><Text className="flavor-chip__label">{label}</Text></>
  if (onClick) return <Button className={`flavor-chip${selected ? ' flavor-chip--selected' : ''}`} style={style} disabled={disabled} onClick={onClick}>{content}</Button>
  return <View className="flavor-chip" style={style}>
    {content}
    {onRemove && <Button className="flavor-chip__remove" style={{ color: 'var(--text)' }} aria-label={`移除${label}`} disabled={disabled} onClick={onRemove}><View className="flavor-chip__cross" /></Button>}
  </View>
}
