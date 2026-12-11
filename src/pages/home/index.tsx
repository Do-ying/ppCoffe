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
import { finishedBean, roastedStock } from '../../domain/stock'
import { calendarDate, restStageInfo } from '../../domain/rest'
import { ROAST_LEVEL_LABELS } from '../../domain/types'

export default function HomePage() {
  useDidShow(openSavedBrewFromHome)
  const [openPeak, setOpenPeak] = useState<string>()
  const [openBatch, setOpenBatch] = useState<string>()
  const { themeClass } = useResolvedTheme()
  const { data: summary } = useQuery({ queryKey: ['summary'], queryFn: api.statsSummary })
  const { data: beans } = useQuery({ queryKey: ['beans'], queryFn: api.listBeans })
  const { data: equipment } = useQuery({ queryKey: ['equipment'], queryFn: api.listEquipment })
  const { data: roasts } = useQuery({ queryKey: ['roasts'], queryFn: api.listRoasts })
  const { data: brews } = useQuery({ queryKey: ['brews', 'stock'], queryFn: api.listAllBrews })

  const defaultWindow = usePeakWindows(s => s.defaultWindow)
  const beanWindows = usePeakWindows(s => s.beanWindows)

  const go = (url: string) => Taro.navigateTo({ url })

  const activeBeans = (beans?.items ?? []).filter(bean => !(roasts && brews && finishedBean(bean, roasts.items, brews.items)))
  const resting = activeBeans.map(bean => ({ bean,
    batches: (roasts?.items ?? []).filter(roast => roast.beanId === bean.id && roast.completed
      && roastedStock(roast, brews?.items ?? []) > 0)
      .sort((a, b) => Date.parse(b.roastDate) - Date.parse(a.roastDate) || b.id.localeCompare(a.id))
  })).filter(({ bean, batches }) => bean.kind === 'green' ? batches.length > 0
    : bean.kind === 'purchased_roasted' && (bean.remainingGrams == null || bean.remainingGrams > 0))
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
            <Text className="stat__value mono">{activeBeans.length}</Text>
            <Text className="stat__unit">支</Text>
          </Button>
        </View>

        {/* 养豆提醒 */}
        <View className="block">
          <View className="section-title-row"><Text className="section-title">养豆状态</Text><Text className="home-english">Resting</Text></View>
          {!(beans && roasts && brews) ? <View className="home-rest-empty dim">正在汇总养豆状态…</View>
            : resting.length ? resting.map(({ bean, batches }) => {
            if (bean.kind === 'green') {
              const peaks = batches.filter(roast => restStageInfo(roast.roastDate, undefined, roast.peakWindow ?? defaultWindow).stage === 'peak').length
              return <View key={bean.id} className="home-rest-group">
                <Button className="home-rest-group__head" aria-expanded={openPeak === bean.id}
                  onClick={() => { setOpenPeak(current => current === bean.id ? undefined : bean.id); setOpenBatch(undefined) }}>
                  <View className="home-rest-group__copy"><Text className="home-rest-group__name">{bean.name}</Text>
                    <Text className="dim home-rest-group__count">{batches.length} 炉养豆记录 · {peaks} 炉在赏味期</Text></View>
                  <View className={`home-rest-group__arrow${openPeak === bean.id ? ' home-rest-group__arrow--open' : ''}`} />
                </Button>
                {openPeak === bean.id && <View className="home-rest-group__batches">
                  {batches.map(roast => <PeakWindowSummary key={roast.id} name={roast.batchNo}
                    subtitle={[calendarDate(new Date(roast.roastDate)), roast.roastLevel && ROAST_LEVEL_LABELS[roast.roastLevel], `剩余 ${roastedStock(roast, brews.items)} g`].filter(Boolean).join(' · ')}
                    date={roast.roastDate} window={roast.peakWindow ?? defaultWindow}
                    expanded={openBatch === roast.id} onToggle={() => setOpenBatch(current => current === roast.id ? undefined : roast.id)}
                    detailLabel="本炉详情" onDetails={() => go(`/pages/curve/index/index?beanId=${encodeURIComponent(bean.id)}&roastId=${encodeURIComponent(roast.id)}`)}
                    onBrew={() => go(`/pages/brew/bean/index?beanId=${encodeURIComponent(bean.id)}&roastBatchId=${encodeURIComponent(roast.id)}`)} />)}
                </View>}
              </View>
            }
            return (
              <PeakWindowSummary
                key={bean.id}
                name={bean.name}
                date={bean.roastDate}
                window={beanWindows[bean.id] ?? defaultWindow}
                expanded={openPeak === bean.id}
                onToggle={() => setOpenPeak(current => current === bean.id ? undefined : bean.id)}
                onDetails={() => go(`/pages/bean/detail/index?id=${encodeURIComponent(bean.id)}`)}
                onBrew={() => go(`/pages/brew/bean/index?beanId=${encodeURIComponent(bean.id)}`)}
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
