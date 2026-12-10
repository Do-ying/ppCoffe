import ActionBar from '../../../components/action-bar'
import { useRef, useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery } from '@tanstack/react-query'
import BackBar from '../../../components/back-bar'
import { METHOD_MAP, POUR_OVER, POUR_OVER_METHODS, isPourOverMethod } from '../../../domain/methods'
import { matchesBrewEquipment } from '../../../platform/brewFlow'
import { api } from '../../../services'
import { useBrewDraft } from '../../../store/useBrewDraft'
import { useResolvedTheme } from '../../../store/useTheme'
import '../bean/index.scss'
import '../params/index.scss'

export default function BrewEquipmentPage() {
  const { themeClass } = useResolvedTheme()
  const route = Taro.useRouter()
  const [entryMethod] = useState(route.params.method ?? POUR_OVER)
  const handPour = entryMethod === POUR_OVER || isPourOverMethod(entryMethod)
  const draft = useBrewDraft(state => state.draft)
  const [methodId, setMethodId] = useState(entryMethod === POUR_OVER ? '' : entryMethod)
  const advancing = useRef(false)
  const equipment = useQuery({ queryKey: ['equipment'], queryFn: api.listEquipment })
  const matching = (equipment.data?.items ?? []).filter(item => matchesBrewEquipment(item.type, entryMethod))

  const next = async () => {
    if (!METHOD_MAP[methodId] || advancing.current) return
    advancing.current = true
    const store = useBrewDraft.getState()
    store.setMethod(methodId)
    if (equipment.data) store.setEquipmentIds(store.draft.equipmentIds.filter(id => matching.some(item => item.id === id)))
    try {
      await Taro.navigateTo({ url: '/pages/brew/recipe/index?from=brew' })
    } finally {
      advancing.current = false
    }
  }

  return (
    <View className={`page ${themeClass}`}>
      <BackBar fallback="/pages/brew/bean/index" />
      <View className="page__header">
        <Text className="page__title">选择器具</Text>
        <Text className="dim list-sub">{handPour ? '手冲' : METHOD_MAP[entryMethod]?.name}</Text>
      </View>
      <View className="page__body">
        {handPour && <View className="block">
          <Text className="section-title">滤杯类型</Text>
          <View className="panel panel--flush selection-list" ariaRole="radiogroup" ariaLabel="滤杯类型">
            {POUR_OVER_METHODS.map((method, index) => <View key={method.id}
              className={`list-row${index > 0 ? ' list-row--bordered' : ''}${methodId === method.id ? ' list-row--selected' : ''}`}
              ariaRole="radio" ariaChecked={methodId === method.id}
              onClick={() => setMethodId(method.id)}>
              <View className="list-row__main">
                <Text className="list-row__title">{method.name.split(' · ').pop()}</Text>
                <Text className="mute list-row__sub">{method.summary}</Text>
              </View>
              {methodId === method.id && <Text className="mono list-row__score">✓</Text>}
            </View>)}
          </View>
        </View>}
        <View className="block">
          <View className="block__head">
            <Text className="section-title">关联器具（可选）</Text>
            <Text className="signal" onClick={() => Taro.navigateTo({ url: '/pages/equipment/edit/index?from=brew' })}>新增器具</Text>
          </View>
          {matching.length > 0 && <View className="panel panel--flush selection-list">
            {matching.map((item, index) => <View key={item.id}
              className={`list-row${index > 0 ? ' list-row--bordered' : ''}`}
              onClick={() => useBrewDraft.getState().toggleEquipment(item.id)}>
              <Text className="list-row__title">{item.name}</Text>
              {draft.equipmentIds.includes(item.id) && <Text className="mono list-row__score">✓</Text>}
            </View>)}
          </View>}
          {equipment.isError && <Text className="signal" onClick={() => void equipment.refetch()}>器具加载失败，重试</Text>}
          {!matching.length && equipment.isSuccess && <View className="empty empty--inline">没有可关联的器具，可直接继续</View>}
        </View>
        <ActionBar>
          <Button className="btn btn--primary" disabled={!METHOD_MAP[methodId]} onClick={() => void next()}>下一步 · 选择方案</Button>
        </ActionBar>
      </View>
    </View>
  )
}
