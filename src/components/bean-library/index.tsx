import { useMemo, useState, type CSSProperties } from 'react'
import { Button, View, Text, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../services'
import { mixedFlavorColor, FLAVOR_CATEGORIES } from '../../domain/flavor'
import FlavorTags from '../flavor-tags'
import { ROAST_LEVEL_LABELS } from '../../domain/types'
import { restStageInfo } from '../../domain/rest'
import { finishedBean } from '../../domain/stock'
import { usePeakWindows } from '../../store/usePeakWindows'
import Icon from '../icon'
import { useResolvedTheme } from '../../store/useTheme'
import { tintFlavorColor } from '../../domain/flavorColor'

import './index.scss'

const PROCESS_LABEL: Record<string, string> = {
  washed: '水洗',
  natural: '日晒',
  honey: '蜜处理',
  anaerobic: '厌氧',
  other: '其他'
}

const STAGE_LABEL: Record<string, string> = {
  resting: '养豆中',
  peak: '赏味期',
  fading: '风味衰减',
  unknown: '日期未知'
}

/** 豆子类型标签（kind 为空表示旧数据待确认） */
const KIND_LABEL: Record<string, string> = {
  green: '生豆',
  purchased_roasted: '成品豆'
}

const VIEW_KEY = 'ppcoffe.beanView'
const VIEW_OPTIONS = [
  { value: 'stack', label: '堆叠' },
  { value: 'expanded', label: '展开' }
] as const
type BeanView = typeof VIEW_OPTIONS[number]['value']
const CARD_TONES = ['stone', 'blue', 'sand', 'plum', 'rose', 'taupe']

export default function BeanLibrary() {
  const { theme } = useResolvedTheme()
  const [beanView, setBeanView] = useState<BeanView>(() => {
    try {
      return Taro.getStorageSync(VIEW_KEY) === 'expanded' ? 'expanded' : 'stack'
    } catch {
      return 'stack'
    }
  })
  const [failedCovers, setFailedCovers] = useState<Record<string, string>>({})
  const defaultWindow = usePeakWindows(state => state.defaultWindow)
  const beanWindows = usePeakWindows(state => state.beanWindows)
  const { data: flavorWheel } = useQuery({ queryKey: ['flavor-wheel'], queryFn: api.flavorWheel })
  const { data: beans } = useQuery({ queryKey: ['beans', 'newest'], queryFn: api.listNewestBeans })
  const { data: brews } = useQuery({ queryKey: ['brews', 'stock'], queryFn: api.listAllBrews })
  const { data: roasts } = useQuery({ queryKey: ['roasts'], queryFn: api.listRoasts })

  const rows = useMemo(() => {
    const sorted = [...(beans?.items ?? [])].filter(bean => !(roasts && brews && finishedBean(bean, roasts.items, brews.items))).sort((a, b) =>
      (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || b.id.localeCompare(a.id)
    )
    let previousTone = -1

    return sorted.map(bean => {
      // 用豆子 ID 生成色系，切换视图和刷新页面时保留配色。
      let hash = 0
      for (const char of bean.id) {
        hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
      }
      const baseTone = hash % CARD_TONES.length
      const tone = baseTone === previousTone ? (baseTone + 1) % CARD_TONES.length : baseTone
      previousTone = tone

      const flavorColor = mixedFlavorColor(bean.flavorGuidance ?? [], flavorWheel?.categories ?? FLAVOR_CATEGORIES)
      const flavorTone = flavorColor?.slice(1).match(/../g)?.map(part => parseInt(part, 16)).join(', ')
      const rest = restStageInfo(bean.kind === 'green' ? undefined : bean.roastDate,
        undefined, beanWindows[bean.id] ?? defaultWindow)
      return {
        bean,
        tone: CARD_TONES[tone],
        flavorTone,
        flavorColor,
        stage: rest.stage,
        days: rest.days,
        roastDate: rest.roastDate,
        brewCount: (brews?.items ?? []).filter(brew => brew.beanId === bean.id).length,
        roastCount: (roasts?.items ?? []).filter(roast => roast.beanId === bean.id).length
      }
    })
  }, [beans, brews, roasts, beanWindows, defaultWindow, flavorWheel])

  const changeView = (view: BeanView) => {
    setBeanView(view)
    try {
      Taro.setStorageSync(VIEW_KEY, view)
    } catch {
      Taro.showToast({ title: '视图仅在本次使用中生效', icon: 'none' })
    }
  }

  const expanded = beanView === 'expanded'

  return (
    <View className="bean-library">
      <View className="bean-library__header">
        <View className="bean-library__heading">
          <Text className="section-title">豆仓</Text>
          <Text className="bean-library__english">Bean library</Text>
        </View>
        <Button
          className="bean-library__add"
          onClick={() => Taro.navigateTo({ url: '/pages/bean/edit/index' })}
        >
          添加豆子
        </Button>
      </View>

      <View className="bean-library__content">
        {rows.length ? (
          <>
            <View className="bean-library__toolbar">
              <Text className="bean-library__count">{rows.length} 支咖啡豆</Text>
              <View className="bean-view-toggle" ariaRole="radiogroup" ariaLabel="豆仓视图">
                {VIEW_OPTIONS.map(option => (
                  <Button
                    key={option.value}
                    className={beanView === option.value ? 'bean-view-option bean-view-option--active' : 'bean-view-option'}
                    ariaRole="radio"
                    ariaChecked={beanView === option.value}
                    onClick={() => changeView(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </View>
            </View>
            <View className={expanded ? 'bean-list' : 'bean-list bean-list--stacked'}>
              {rows.map(({ bean, tone, flavorTone, flavorColor, days, stage, roastDate, brewCount, roastCount }) => (
                <View
                  className={`bean-card bean-card--${tone}${flavorColor ? ' bean-card--flavored' : ''}`}
                  key={bean.id}
                  style={flavorTone && flavorColor ? { '--bean-tone': flavorTone, '--bean-bg': tintFlavorColor(flavorColor, .30, theme === 'dark' ? '#202124' : '#FFFFFF'), '--bean-edge': tintFlavorColor(flavorColor, .55, theme === 'dark' ? '#202124' : '#FFFFFF') } as CSSProperties : undefined}
                  data-flavor-color={flavorColor}
                  onClick={() => Taro.navigateTo({ url: `/pages/bean/detail/index?id=${bean.id}` })}
                >
                  <View className="bean-card__header-line">
                    <Text className="bean-card__origin">
                      {[bean.origin.region || bean.origin.country, bean.origin.farm].filter(Boolean).join(' · ') || '产地未填写'}
                    </Text>
                    <View className="bean-card__type">
                      <Text className={bean.kind ? 'dim' : 'danger'}>
                        {bean.kind ? KIND_LABEL[bean.kind] : '待确认类型'}
                      </Text>
                      {bean.kind === 'purchased_roasted' && bean.roastLevel && (
                        <Text className="bean-card__roast">
                          {ROAST_LEVEL_LABELS[bean.roastLevel]}
                        </Text>
                      )}
                    </View>
                  </View>
                  <View className="bean-card__head">
                    <Text className="bean-card__name">{bean.name}</Text>
                    {bean.imageUrl && failedCovers[bean.id] !== bean.imageUrl ? (
                      <Image className="bean-card__cover" src={bean.imageUrl} mode="aspectFill"
                        onError={() => setFailedCovers(previous => ({ ...previous, [bean.id]: bean.imageUrl as string }))} />
                    ) : (
                      <View className="bean-card__cover bean-card__cover--empty"><Icon name="bean" /></View>
                    )}
                  </View>
                  <View className="bean-card__fields">
                    <View>
                      <Text className="bean-card__field-label">处理方式</Text>
                      <Text>{PROCESS_LABEL[bean.process] ?? '—'}</Text>
                    </View>
                    <View>
                      <Text className="bean-card__field-label">海拔</Text>
                      <Text>{bean.origin.altitudeMasl == null ? '—' : `${bean.origin.altitudeMasl} m`}</Text>
                    </View>
                    <View>
                      <Text className="bean-card__field-label">豆种</Text>
                      <Text>{bean.origin.variety || '—'}</Text>
                    </View>
                  </View>
                  {expanded && (
                    <>
                      {(bean.roaster || (bean.origin.region && bean.origin.country)) && (
                        <Text className="bean-card__source">
                          {[bean.origin.region && bean.origin.country, bean.roaster].filter(Boolean).join(' · ')}
                        </Text>
                      )}
                      {bean.tags.length > 0 && (
                        <View className="bean-card__tags">
                          {bean.tags.map(tag => <Text className="tag" key={tag}>{tag}</Text>)}
                        </View>
                      )}
                      <View className="bean-card__history">
                        <Text className={stage === 'peak' ? 'signal' : stage === 'resting' ? 'warn' : 'dim'}>
                          {bean.kind === 'green' ? (roasts?.items.some(roast => roast.beanId === bean.id && roast.completed) ? '按烘焙批次查看养豆状态' : '待烘焙') : STAGE_LABEL[stage]}
                          {days != null ? ` · ${days} 天` : ''}
                        </Text>
                        {roastDate && <Text>烘焙 {roastDate}</Text>}
                        <Text>{brewCount} 冲煮 · {roastCount} 烘焙</Text>
                      </View>
                    </>
                  )}
                  {!!bean.flavorGuidance?.length && (
                    <View className="bean-card__flavors">
                      <Text className="bean-card__flavors-label">风味</Text>
                      <FlavorTags items={bean.flavorGuidance} compact />
                    </View>
                  )}
                  <View className="bean-card__foot">
                    <Text>
                      {bean.remainingGrams == null ? '库存待核对' : `剩余 ${bean.remainingGrams} g`}
                    </Text>
                    <Text className={bean.costPerGram == null ? 'dim' : 'bean-card__price'}>
                      {bean.costPerGram == null ? '未填写采购价' : `¥${bean.costPerGram.toFixed(4)}／克`}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : (
          <View className="empty">
            豆仓还是空的{'\n'}先添加一支豆子，冲煮与烘焙记录都会挂在它下面
          </View>
        )}
      </View>
    </View>
  )
}
