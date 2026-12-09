import { useState } from 'react'
import { Button, View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../services'
import { openSavedBrewFromHome } from '../../platform/navigation'

import './index.scss'
import { useResolvedTheme } from '../../store/useTheme'
import { usePeakWindows } from '../../store/usePeakWindows'
import Icon from '../../components/icon'
import BeanLibrary from '../../components/bean-library'
import PeakWindowSummary from '../../components/peak-window/summary'

export default function HomePage() {
  useDidShow(openSavedBrewFromHome)
  const [openPeak, setOpenPeak] = useState<string>()
  const { themeClass } = useResolvedTheme()
  const { data: summary } = useQuery({ queryKey: ['summary'], queryFn: api.statsSummary })
  const { data: beans } = useQuery({ queryKey: ['beans'], queryFn: api.listBeans })
  const { data: equipment } = useQuery({ queryKey: ['equipment'], queryFn: api.listEquipment })

  const defaultWindow = usePeakWindows(s => s.defaultWindow)
  const beanWindows = usePeakWindows(s => s.beanWindows)

  const go = (url: string) => Taro.navigateTo({ url })

  const resting = [
    ...(summary?.restingBeans ?? []),
    ...(beans?.items ?? []).filter(b => b.kind === 'purchased_roasted' && !b.roastDate).map(b => ({
      beanId: b.id, name: b.name, roastDate: null, roastBatchId: undefined, batchNo: undefined
    }))
  ]
  const openRecords = () => Taro.switchTab({ url: '/pages/brew/list/index' })

  return (
    <View className={`page home-page ${themeClass}`}>
      <View className="page__header">
        <View className="home-top">
          <View className="home-brand">
            <View className="home-brand__icon">
              <Icon name="cup" size={34} />
            </View>
            <View>
              <Text className="page__title">ppCoffe</Text>
              <Text className="dim home-sub">把风味做成可比较的数据</Text>
            </View>
          </View>
          <Button className="home-settings" onClick={() => go('/pages/settings/index')}>设置</Button>
        </View>
      </View>

      <View className="page__body">
        {/* 统计 */}
        <View className="stat-row">
          <Button className="stat" onClick={openRecords}>
            <View className="stat__label">
              <Icon name="cup" size={24} />
              <Text className="eyebrow">本周冲煮</Text>
            </View>
            <Text className="stat__value mono">{summary?.week.brewCount ?? 0}</Text>
            <Text className="stat__unit">杯</Text>
          </Button>
          <Button className="stat" onClick={() => Taro.switchTab({ url: '/pages/equipment/list/index' })}>
            <View className="stat__label">
              <Icon name="tool" size={24} />
              <Text className="eyebrow">器具</Text>
            </View>
            <Text className="stat__value mono">{equipment?.items.length ?? 0}</Text>
            <Text className="stat__unit">件</Text>
          </Button>
          <Button className="stat" onClick={() => Taro.pageScrollTo({ selector: '#home-bean-library', duration: 240 })}>
            <View className="stat__label">
              <Icon name="bean" size={24} />
              <Text className="eyebrow">豆仓</Text>
            </View>
            <Text className="stat__value mono">{beans?.items.length ?? 0}</Text>
            <Text className="stat__unit">支</Text>
          </Button>
        </View>

        {/* 养豆提醒 */}
        <View className="block">
          <View className="section-title-row"><Text className="section-title">养豆状态</Text><Text className="home-english">Resting</Text></View>
          {resting.length ? resting.map(bean => {
            const key = bean.roastBatchId ?? bean.beanId
            const batchQuery = bean.roastBatchId ? `&roastBatchId=${encodeURIComponent(bean.roastBatchId)}` : ''
            return (
              <PeakWindowSummary
                key={key}
                name={bean.name}
                batchNo={bean.batchNo}
                date={bean.roastDate}
                window={beanWindows[bean.beanId] ?? defaultWindow}
                expanded={openPeak === key}
                onToggle={() => setOpenPeak(current => current === key ? undefined : key)}
                onDetails={() => go(`/pages/bean/detail/index?id=${encodeURIComponent(bean.beanId)}${batchQuery}`)}
                onBrew={() => go(`/pages/brew/bean/index?beanId=${encodeURIComponent(bean.beanId)}${batchQuery}`)}
              />
            )
          }) : <View className="home-rest-empty dim">暂无养豆记录</View>}
        </View>

        <View className="block" id="home-bean-library">
          <BeanLibrary />
        </View>
      </View>
    </View>
  )
}
