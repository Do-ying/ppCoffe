import { useState } from 'react'
import { Button, View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api } from '../../../services'
import { BREW_METHODS, BREW_METHOD_CHOICES, METHOD_MAP, POUR_OVER } from '../../../domain/methods'
import { calendarDate } from '../../../domain/rest'
import { finishedBean, roastedStock } from '../../../domain/stock'
import Icon, { type IconName } from '../../../components/icon'
import { useQuickMethods } from '../../../store/useQuickMethods'

import './index.scss'
import { useResolvedTheme } from '../../../store/useTheme'

/** 冲煮方式 → 器具图标（计划书第六节：方式名称前放对应的器具小图标） */
const METHOD_ICON: Record<string, IconName> = {
  [POUR_OVER]: 'cup',
  french_press: 'tool',
  siphon: 'flame',
  moka: 'tool',
  espresso: 'tool',
  aeropress: 'tool',
  fp: 'tool',
  cold_brew: 'cup'
}

const METHOD_ENGLISH: Record<string, string> = {
  [POUR_OVER]: 'Pour over',
  french_press: 'French press', siphon: 'Siphon', moka: 'Moka pot', espresso: 'Espresso',
  aeropress: 'AeroPress', cold_brew: 'Cold brew'
}

export default function BrewListPage() {
  const { themeClass } = useResolvedTheme()
  const [filter, setFilter] = useState<string>('all')
  const [showDrunk, setShowDrunk] = useState(false)
  const history = useInfiniteQuery({
    queryKey: ['brews', 'history', filter],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api.listBrews({
      method: filter === 'all' ? undefined : filter,
      limit: 20,
      cursor: pageParam ?? undefined
    }),
    getNextPageParam: page => page.pagination?.nextCursor ?? undefined
  })
  const { data: beans } = useQuery({ queryKey: ['beans'], queryFn: api.listBeans })
  const { data: roasts } = useQuery({ queryKey: ['roasts'], queryFn: api.listRoasts })
  const { data: allBrews } = useQuery({ queryKey: ['brews', 'stock'], queryFn: api.listAllBrews })
  const drunk = roasts && allBrews ? (beans?.items ?? []).map(bean => ({ bean,
    batches: roasts.items.filter(roast => roast.beanId === bean.id && roast.completed && roast.outGrams > 0
      && roastedStock(roast, allBrews.items) === 0)
      .sort((a, b) => Date.parse(b.roastDate) - Date.parse(a.roastDate) || b.id.localeCompare(a.id))
  })).filter(({ bean, batches }) => bean.kind === 'green' ? batches.length > 0 : finishedBean(bean, roasts.items, allBrews.items)) : []

  const quickMethodIds = useQuickMethods(state => state.methodIds)
  const quickMethods = BREW_METHOD_CHOICES.filter(method => quickMethodIds.includes(method.id))
  const go = (url: string) => Taro.navigateTo({ url })

  const loadedRecords = (history.data?.pages ?? []).flatMap(page => page.items)
  const list = [...new Map(loadedRecords.map(item => [item.id, item])).values()]

  return (
    <View className={`page brew-log-page ${themeClass}`}>
      <View className="page__header">
        <Text className="page__title">记录</Text>
        <Text className="record-english">Brew log</Text>
      </View>

      <View className="page__body">
        <View className="record-quick">
          <View className="block__head">
            <View className="record-title-row">
              <Text className="section-title">快速记录</Text>
              <Text className="record-english">Quick log</Text>
            </View>
            <Button className="record-all" onClick={() => go('/pages/brew/method/index?from=records')}>
              全部方式
              <View className="record-chevron" ariaHidden />
            </Button>
          </View>
          {quickMethods.length ? (
            <View className="quick-grid">
              {quickMethods.map(m => {
                const english = METHOD_ENGLISH[m.id]
                const ratio = METHOD_MAP[m.id]?.params.ratio?.target
                return (
                  <Button
                    key={m.id}
                    className={m.id === POUR_OVER ? 'quick-item quick-item--pour' : 'quick-item'}
                    onClick={() => go(`/pages/brew/bean/index?method=${m.id}`)}
                  >
                    <View className="quick-item__label">
                      <View className="quick-item__icon"><Icon name={METHOD_ICON[m.id] ?? 'cup'} size={24} /></View>
                      <View className="quick-item__text">
                        <Text className="quick-item__name">{m.name}</Text>
                        {english && <Text className="quick-item__variant">{english}</Text>}
                      </View>
                    </View>
                    {ratio ? <Text className="quick-item__hint">1:{ratio}</Text> : <View className="record-chevron" ariaHidden />}
                  </Button>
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
        <View className="record-drunk">
          <Button className="record-drunk__toggle" aria-expanded={showDrunk} onClick={() => setShowDrunk(value => !value)}>
            <Text className="section-title">这些年喝过的豆</Text>
            <Text className="dim">{drunk.length} 支 · {showDrunk ? '收起' : '展开'}</Text>
          </Button>
          {showDrunk && (drunk.length ? <View className="panel panel--flush">
            {drunk.map(({ bean, batches }, index) => <View key={bean.id} className={`record-drunk__item${index ? ' record-drunk__item--bordered' : ''}`}>
              <Button className="record-drunk__bean" onClick={() => go(`/pages/bean/detail/index?id=${encodeURIComponent(bean.id)}`)}>
                <View><Text className="list-row__title">{bean.name}</Text>
                  <Text className="dim list-sub">{bean.kind === 'green' ? `${batches.length} 个已喝完的烘焙批次` : '成品豆 · 已喝完'} · {bean.origin.country}</Text></View>
                <View className="record-chevron" ariaHidden />
              </Button>
              {batches.map(roast => <Button key={roast.id} className="record-drunk__batch"
                onClick={() => go(`/pages/curve/index/index?beanId=${encodeURIComponent(bean.id)}&roastId=${encodeURIComponent(roast.id)}`)}>
                <Text>{roast.batchNo}</Text><Text className="dim">{calendarDate(new Date(roast.roastDate))} · 本炉记录 ›</Text>
              </Button>)}
            </View>)}
          </View> : <View className="empty empty--inline">喝完的成品豆和烘焙批次会保留在这里。</View>)}
        </View>

        <View className="record-history">
          <Text className="section-title">冲煮记录</Text>
          <Text className="dim list-sub">已加载 {list.length} 条</Text>
        </View>
        <ScrollView className="filters" scrollX>
          <View
            className={filter === 'all' ? 'filter-chip filter-chip--active' : 'filter-chip'}
            onClick={() => setFilter('all')}
          >
            全部
          </View>
          {BREW_METHODS.map(m => (
            <View
              key={m.id}
              className={filter === m.id ? 'filter-chip filter-chip--active' : 'filter-chip'}
              onClick={() => setFilter(m.id)}
            >
              {m.name}
            </View>
          ))}
        </ScrollView>

        {list.length ? (
          <View className="panel panel--flush">
            {list.map((b, i) => {
              const method = BREW_METHODS.find(m => m.id === b.method)
              const bean = beans?.items.find(x => x.id === b.beanId)
              const pts = b.curve?.points ?? []
              const dur = pts.length ? pts[pts.length - 1].t : 0
              const w = pts.length ? pts[pts.length - 1].w : 0
              return (
                <View
                  key={b.id}
                  className={i > 0 ? 'list-row list-row--bordered' : 'list-row'}
                  onClick={() => Taro.navigateTo({ url: `/pages/brew/detail/index?id=${b.id}` })}
                >
                  <View className="list-row__main">
                    <Text className="list-row__title">{bean?.name ?? '未知豆子'}</Text>
                    <Text className="mute list-row__sub">
                      {method?.name} · {b.params.doseGrams}g / {b.params.waterGrams}g
                    </Text>
                    <Text className="mute list-row__sub">
                      {b.params.brewSeconds}s · {b.params.temperature}℃ · 曲线 {dur}s / {w}g
                    </Text>
                  </View>
                  <View className="list-row__side">
                    <Text className="mono list-row__score">{b.flavor.overall}</Text>
                    <Text className="mute list-row__meta">
                      {calendarDate(new Date(b.brewDate))}
                    </Text>
                  </View>
                </View>
              )
            })}
          </View>
        ) : (
          <View className="empty">{history.isPending ? '正在加载记录…' : history.isError ? '记录加载失败' : '这个筛选下还没有记录'}</View>
        )}
        {(history.hasNextPage || history.isError) && (
          <View className="actions">
            <View className="btn btn--ghost" onClick={history.isFetching ? undefined : () => {
              if (history.hasNextPage) void history.fetchNextPage()
              else void history.refetch()
            }}>
              {history.isFetching ? '加载中…' : history.isError ? '重试' : '加载更多'}
            </View>
          </View>
        )}
      </View>
    </View>
  )
}
