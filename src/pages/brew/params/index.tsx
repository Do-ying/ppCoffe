import ActionBar from '../../../components/action-bar'
import { useMemo } from 'react'
import { View, Text, Input, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery } from '@tanstack/react-query'
import { clockText } from '../../../domain/brewGuide'
import { METHOD_MAP, calcRatio, validateParams } from '../../../domain/methods'
import { useBrewDraft } from '../../../store/useBrewDraft'
import { api, isBrowserMode, isLocalMode, isMockMode } from '../../../services'
import { roastedStock } from '../../../domain/stock'
import { NumberControl, DurationControl } from '../../../components/parameter-control'

import './index.scss'
import { useResolvedTheme } from '../../../store/useTheme'
import BackBar from '../../../components/back-bar'

export default function ParamsPage() {
  const { themeClass } = useResolvedTheme()
  const draft = useBrewDraft(s => s.draft)
  const setParam = useBrewDraft(s => s.setParam)
  const method = METHOD_MAP[draft.methodId]

  const { data: equipmentList } = useQuery({
    queryKey: ['equipment'],
    queryFn: api.listEquipment
  })

  const equipment = equipmentList?.items ?? []
  const checkStock = (isBrowserMode || isLocalMode || isMockMode) && !!draft.beanId
  const { data: bean, isError: beanError } = useQuery({
    queryKey: ['bean', draft.beanId], queryFn: () => api.getBean(draft.beanId!),
    enabled: checkStock && !draft.roastBatchId
  })
  const { data: roast, isError: roastError } = useQuery({
    queryKey: ['roast', draft.roastBatchId], queryFn: () => api.getRoast(draft.roastBatchId!),
    enabled: checkStock && !!draft.roastBatchId
  })
  const { data: brews, isError: brewsError } = useQuery({
    queryKey: ['beanBrews', draft.beanId], queryFn: () => api.beanBrews(draft.beanId!),
    enabled: checkStock && !!draft.roastBatchId
  })
  const available = draft.roastBatchId
    ? roast && brews && roastedStock(roast, brews.items)
    : bean?.remainingGrams
  const stockError = draft.roastBatchId ? roastError || brewsError : beanError
  const stockNotice = !checkStock ? '' : stockError ? '库存读取失败，请重新选豆'
    : available == null ? '正在核对库存…'
    : draft.params.doseGrams > available ? `库存不足，仅剩 ${available} g，请调整粉量或重新选豆` : ''
  const selectedEquipment = equipment.filter(item => draft.equipmentIds.includes(item.id))
  const selectedGrinder = selectedEquipment.find(item => item.type === 'grinder')

  const ratio = calcRatio(draft.params)
  const issues = useMemo(
    () => validateParams(draft.methodId, draft.params as never),
    [draft.methodId, draft.params]
  )
  const blocking = issues.find(issue => issue.severity === 'error')
  const ready = !blocking && [draft.params.doseGrams, draft.params.waterGrams, draft.params.brewSeconds]
    .every(value => Number.isFinite(value) && value > 0) && Number.isFinite(draft.params.temperature)

  if (!method) {
    return (
      <View className={`page ${themeClass}`}>
        <BackBar fallback="/pages/brew/list/index" />
        <View className="empty">请先选择冲煮方式</View>
      </View>
    )
  }

  const ratioSpec = method.params.ratio
  const ratioIssue = issues.find(i => i.field === 'ratio')

  return (
    <View className={`page ${themeClass}`}>
      <BackBar fallback="/pages/brew/list/index" />
      <View className="page__header">
        <Text className="eyebrow">{method.name}</Text>
        <Text className="page__title">{draft.recipe?.name ?? '准备冲煮'}</Text>
        <Text className="dim method-sub">{draft.recipe?.notes ?? method.summary}</Text>
      </View>

      <View className="page__body">
        {/* 粉液比读数 */}
        <View className="ratio-box">
          <View>
            <Text className="eyebrow">粉水比 / BREW RATIO</Text>
            <Text className="ratio-box__value mono">1 : {ratio.toFixed(2)}</Text>
          </View>
          {ratioSpec?.range && (
            <View className="ratio-box__range">
              <Text className="mute">建议区间</Text>
              <Text className="mono">1:{ratioSpec.range[0]} – 1:{ratioSpec.range[1]}</Text>
            </View>
          )}
        </View>

        {ratioIssue && (
          <View className={ratioIssue.severity === 'error' ? 'issue issue--error' : 'issue'}>
            <Text className={ratioIssue.severity === 'error' ? 'danger' : 'warn'}>
              {ratioIssue.severity === 'error' ? '偏差过大' : '略偏离区间'}：当前 1:
              {ratio.toFixed(2)}，该方式建议 1:{ratioSpec?.range?.[0]}–1:{ratioSpec?.range?.[1]}
            </Text>
          </View>
        )}

        {/* 参数表单 */}
        <View className="block">
          <Text className="section-title">冲煮参数</Text>
          {draft.recipe ? (
            <View className="panel panel--flush brew-plan-fields">
              {([
                ['doseGrams', '粉量', 'g'],
                ['waterGrams', '总水量', 'g'],
                ['temperature', '水温', '℃']
              ] as const).map(([key, label, unit]) => (
                <View className="brew-plan-entry" key={key}>
                  <View className="list-row">
                    <Text>{label}</Text>
                    <NumberControl label={label} value={draft.params[key]} onChange={value => setParam(key, value)} unit={unit}
                      min={key === 'doseGrams' ? 0.1 : 1} max={key === 'temperature' ? 100 : key === 'doseGrams' ? 2000 : 10000}
                      step={key === 'temperature' ? 1 : 0.1} presets={key === 'doseGrams' ? [12, 15, 18, 20] : []} />
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          {Object.values(method.params)
            .filter(spec => spec.key !== 'ratio' && (!draft.recipe || spec.key === 'yieldGrams' || spec.key === 'pressureBar'))
            .map(spec => {
              const value = (draft.params as never as Record<string, number | string | undefined>)[
                spec.key
              ]
              const num = typeof value === 'number' ? value : spec.default ?? 0
              const issue = issues.find(i => i.field === spec.key)
              return (
                <View className="param" key={spec.key}>
                  <View className="param__head">
                    <Text className="param__label">
                      {spec.key === 'grindSetting' ? '研磨度参考' : spec.label}
                    </Text>
                    <Text className="mono param__value">
                      {spec.key === 'grindSetting'
                        ? draft.params.grindSetting || '见下方输入'
                        : `${num}${spec.unit ?? ''}`}
                    </Text>
                  </View>
                  {spec.key === 'brewSeconds' ? <DurationControl label={spec.label} value={num}
                    min={1} max={draft.methodId === 'cold_brew' ? 86400 : 3600} onChange={value => setParam('brewSeconds', value)} />
                    : spec.key !== 'grindSetting' && <NumberControl label={spec.label} value={num}
                      min={spec.key === 'doseGrams' ? 0.1 : spec.required ? 1 : 0}
                      max={spec.key === 'temperature' ? 100 : spec.key === 'pressureBar' ? 20 : spec.key === 'doseGrams' ? 2000 : 10000}
                      step={spec.unit === 'g' || spec.key === 'pressureBar' ? 0.1 : 1} unit={spec.unit}
                      onChange={value => setParam(spec.key as never, value)} />}
                  {spec.range && <Text className="param__range">建议 {spec.range[0]} – {spec.range[1]} {spec.unit ?? ''}</Text>}
                  {spec.hint && <Text className="param__hint mute">{spec.hint}</Text>}
                  {issue && (
                    <Text className={issue.severity === 'error' ? 'danger param__issue' : 'warn param__issue'}>
                      {issue.label}超出建议区间
                    </Text>
                  )}
                </View>
              )
            })}
        </View>

        {selectedEquipment.length > 0 && <View className="block">
          <Text className="section-title">本次器具</Text>
          <Text className="param__hint mute">{selectedEquipment.map(item => item.name).join(' · ')}</Text>
        </View>}

        {/* 研磨度 */}
        <View className="block">
          <Text className="section-title">研磨度</Text>
          <View className="form">
            <View className="form__row">
              <Text className="form__label">刻度</Text>
              <Input
                className="form__input"
                value={draft.params.grindSetting || ''}
                placeholder={selectedGrinder ? '如 #22 / 刻度 18' : '如 22 格'}
                onInput={e => setParam('grindSetting' as never, e.detail.value)}
              />
            </View>
          </View>
          {selectedGrinder?.notes && (
            <Text className="param__hint mute">
              {selectedGrinder.name} 基准：{selectedGrinder.notes}
            </Text>
          )}
        </View>

        {draft.recipe && (
          <View className="block">
            <View className="block__head">
              <Text className="section-title">步骤预览</Text>
              <Text className="signal">{clockText(draft.params.brewSeconds)} 完成</Text>
            </View>
            <View className="panel panel--flush">
              {draft.steps.map((step, i) => <View className="list-row list-row--bordered" key={i}>
                <Text className="recipe-step-time">{clockText(draft.steps[i - 1]?.atSecond ?? 0)}</Text>
                <View className="list-row__main"><Text>{step.label}</Text></View>
                <Text>{step.toGrams} g</Text>
              </View>)}
            </View>
          </View>
        )}
        <ActionBar>
          {stockNotice ? <Text className="warn">{stockNotice}</Text>
            : !ready && <Text className="warn">{blocking ? `${blocking.label}超出允许范围` : '请检查冲煮参数'}</Text>}
          <Button className="btn btn--primary" disabled={!ready || !!stockNotice}
            onClick={() => Taro.navigateTo({ url: '/pages/brew/timer/index' })}>开始冲煮</Button>
        </ActionBar>
      </View>
    </View>
  )
}
