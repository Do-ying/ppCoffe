import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../services'
import { openSavedBrewFromHome } from '../../platform/navigation'
import { BREW_METHODS } from '../../domain/methods'
import { restStageInfo } from '../../domain/rest'

import './index.scss'
import { useResolvedTheme } from '../../store/useTheme'
import { useQuickMethods } from '../../store/useQuickMethods'
import { usePeakWindows } from '../../store/usePeakWindows'
import Icon, { type IconName } from '../../components/icon'

/** 冲煮方式 → 器具图标（计划书第六节：方式名称前放对应的器具小图标） */
const METHOD_ICON: Record<string, IconName> = {
  pour_over_v60: 'cup',
  pour_over_kalita: 'cup',
  pour_over_origami: 'cup',
  chemex: 'cup',
  french_press: 'tool',
  siphon: 'flame',
  moka: 'tool',
  espresso: 'tool',
  aeropress: 'tool',
  fp: 'tool',
  cold_brew: 'cup'
}

const RESTING_LABEL: Record<string, string> = {
  resting: '养豆中',
  peak: '赏味期',
  fading: '风味衰减'
}

const METHOD_ENGLISH: Record<string, string> = {
  french_press: 'French press', siphon: 'Siphon', moka: 'Moka pot', espresso: 'Espresso',
  aeropress: 'AeroPress', cold_brew: 'Cold brew'
}

export default function HomePage() {
  useDidShow(openSavedBrewFromHome)
  const { themeClass } = useResolvedTheme()
  const { data: summary } = useQuery({ queryKey: ['summary'], queryFn: api.statsSummary })
  const { data: beans } = useQuery({ queryKey: ['beans'], queryFn: api.listBeans })
  const { data: equipment } = useQuery({ queryKey: ['equipment'], queryFn: api.listEquipment })
  const { data: brews } = useQuery({ queryKey: ['brews', 'recent'], queryFn: () => api.listBrews({ limit: 5 }) })

  const quickMethodIds = useQuickMethods(s => s.methodIds)
  const defaultWindow = usePeakWindows(s => s.defaultWindow)
  const beanWindows = usePeakWindows(s => s.beanWindows)
  const quickMethods = BREW_METHODS.filter(method => quickMethodIds.includes(method.id))

  const go = (url: string) => Taro.navigateTo({ url })

  const recent = brews?.items ?? []
  const openRecords = () => go('/pages/brew/list/index')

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
          <View className="home-settings" onClick={() => go('/pages/settings/index')}><Text>设置</Text></View>
        </View>
      </View>

      <View className="page__body">
        {/* 统计 */}
        <View className="stat-row">
          <View className="stat" onClick={openRecords}>
            <View className="stat__label">
              <Icon name="cup" size={24} />
              <Text className="eyebrow">本周冲煮</Text>
            </View>
            <Text className="stat__value mono">{summary?.week.brewCount ?? 0}</Text>
            <Text className="stat__unit">杯</Text>
          </View>
          <View className="stat" onClick={() => Taro.switchTab({ url: '/pages/equipment/list/index' })}>
            <View className="stat__label">
              <Icon name="tool" size={24} />
              <Text className="eyebrow">器具</Text>
            </View>
            <Text className="stat__value mono">{equipment?.items.length ?? 0}</Text>
            <Text className="stat__unit">件</Text>
          </View>
          <View className="stat" onClick={() => Taro.switchTab({ url: '/pages/bean/list/index' })}>
            <View className="stat__label">
              <Icon name="bean" size={24} />
              <Text className="eyebrow">豆仓</Text>
            </View>
            <Text className="stat__value mono">{beans?.items.length ?? 0}</Text>
            <Text className="stat__unit">支</Text>
          </View>
        </View>

        {/* 养豆提醒 */}
        <View className="block">
          <View className="section-title-row"><Text className="section-title">养豆状态</Text><Text className="home-english">Resting</Text></View>
          {!!summary?.restingBeans?.length ? (
            <View className="panel panel--flush">
              {summary.restingBeans.map((b, i) => {
                const { stage, days } = restStageInfo(b.roastDate, undefined, beanWindows[b.beanId] ?? defaultWindow)
                return (
                  <View
                    key={b.roastBatchId ?? b.beanId}
                    className={i > 0 ? 'list-row list-row--bordered' : 'list-row'}
                    onClick={() => go(`/pages/bean/detail/index?id=${b.beanId}`)}
                  >
                    <View className="list-row__main">
                      <Text className="list-row__title">{b.name}</Text>
                      <Text className="mute list-row__sub">
                        {b.batchNo && `${b.batchNo} · `}烘焙 {b.roastDate}
                      </Text>
                    </View>
                    <View className="list-row__side">
                      <Text className="mono list-row__meta">{days ?? b.daysSinceRoast} 天</Text>
                      <Text
                        className={
                          stage === 'peak' ? 'signal' : stage === 'resting' ? 'warn' : 'danger'
                        }
                      >
                        {RESTING_LABEL[stage] ?? RESTING_LABEL[b.stage]}
                      </Text>
                    </View>
                  </View>
                )
              })}
            </View>
          ) : <View className="home-rest-empty dim">暂无养豆记录</View>}
        </View>

        {/* 快速记录 */}
        <View className="block">
          <View className="block__head">
            <View className="section-title-row">
              <Text className="section-title">快速记录</Text>
              <Text className="home-english">Quick log</Text>
            </View>
            <Text className="home-all signal" onClick={() => go('/pages/brew/bean/index')}>
              全部方式
            </Text>
          </View>
          {quickMethods.length ? (
            <View className="quick-grid">
              {quickMethods.map(m => {
                const [name, variant] = m.name.split(' · ')
                const english = variant ?? METHOD_ENGLISH[m.id]
                return (
                  <View
                    key={m.id}
                    className="quick-item"
                    onClick={() => go(`/pages/brew/bean/index?method=${m.id}`)}
                  >
                    <View className="quick-item__label">
                      <View className="quick-item__icon"><Icon name={METHOD_ICON[m.id] ?? 'cup'} size={24} /></View>
                      <View className="quick-item__text">
                        <Text className="quick-item__name">{name}</Text>
                        {english && <Text className="quick-item__variant">{english}</Text>}
                      </View>
                    </View>
                    <Text className="quick-item__hint">
                      {m.params.ratio?.target ? `1:${m.params.ratio.target}` : m.grindHint.slice(0, 4)}
                    </Text>
                  </View>
                )
              })}
            </View>
          ) : (
            <View className="empty empty--inline">
              <Text>还没有常用方式，</Text>
              <Text className="signal" onClick={() => go('/pages/settings/index')}>
                去设置中勾选
              </Text>
            </View>
          )}
        </View>

        {/* 最近记录 */}
        <View className="block">
          <View className="block__head">
            <View className="section-title-row" onClick={openRecords}><Text className="section-title">记录</Text><Text className="home-english">Brew log</Text></View>
            <Text className="home-all signal" onClick={openRecords}>
              全部记录 ›
            </Text>
          </View>
          {recent.length ? (
            <View className="panel panel--flush">
              {recent.map((b, i) => {
                const method = BREW_METHODS.find(m => m.id === b.method)
                const bean = beans?.items.find(x => x.id === b.beanId)
                return (
                  <View
                    key={b.id}
                    className={i > 0 ? 'list-row list-row--bordered' : 'list-row'}
                    onClick={() => go(`/pages/brew/detail/index?id=${b.id}`)}
                  >
                    <View className="list-row__main">
                      <Text className="list-row__title">{bean?.name ?? '未知豆子'}</Text>
                      <Text className="mute list-row__sub">
                        {method?.name} · {b.params.doseGrams}g / {b.params.waterGrams}g ·{' '}
                        {b.params.brewSeconds}s
                      </Text>
                    </View>
                    <View className="list-row__side">
                      <Text className="mono list-row__score">{b.flavor.overall}</Text>
                      <Text className="mute list-row__meta">
                        1:{b.params.ratio?.toFixed(1)}
                      </Text>
                    </View>
                  </View>
                )
              })}
            </View>
          ) : (
            <View className="empty">还没有冲煮记录，从「全部方式」开始第一杯</View>
          )}
        </View>
      </View>
    </View>
  )
}
