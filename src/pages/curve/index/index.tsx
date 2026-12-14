import { useMemo, useState } from 'react'
import { Button, View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../services'
import { BREW_METHODS } from '../../../domain/methods'
import { curveStats } from '../../../domain/curve/generate'
import { developmentSeconds, roastCurveStats } from '../../../domain/curve/roast'
import { ROAST_EVENT_LABELS, ROAST_LEVEL_LABELS } from '../../../domain/types'
import CurveChart from '../../../components/chart/CurveChart'
import RoastCurveChart from '../../../components/chart/RoastCurveChart'
import { useResolvedTheme } from '../../../store/useTheme'
import { useRoasting } from '../../../store/useRoasting'
import { chartPalette } from '../../../styles/colors'
import BackBar from '../../../components/back-bar'
import PeakWindowCard from '../../../components/peak-window/card'
import { confirmRoastDeletion } from '../../../platform/roastActions'

import './index.scss'

const durationLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`

function CurveMetrics({ rows }: { rows: { name: string; value: string }[] }) {
  return <View className={`curve-metrics${rows.length === 4 ? ' curve-metrics--four' : ''}`}>
    {rows.map(row => <View className="curve-metrics__item" key={row.name}>
      <Text className="dim">{row.name}</Text><Text className="curve-metrics__value">{row.value}</Text>
    </View>)}
  </View>
}

function LineLegend({ name, color, dashed }: { name: string; color: string; dashed?: boolean }) {
  return <View className="curve-line-key"><View className={dashed ? 'curve-line-key__sample dashed' : 'curve-line-key__sample'} style={{ borderColor: color }} /><Text>{name}</Text></View>
}

export default function CurvePage() {
  const { theme, themeClass } = useResolvedTheme()
  const roastingEnabled = useRoasting(s => s.enabled)
  const palette = chartPalette(theme)
  const router = Taro.useRouter()
  const queryClient = useQueryClient()
  const beanId = router.params.beanId as string | undefined
  const roastId = router.params.roastId as string | undefined
  const [tab, setTab] = useState<'brew' | 'roast'>(roastId ? 'roast' : 'brew')
  const [selectedBrewId, setSelectedBrewId] = useState('')
  const [selectedRoastId, setSelectedRoastId] = useState(roastId ?? '')
  const [deletingRoast, setDeletingRoast] = useState(false)

  const { data: brews } = useQuery({
    queryKey: beanId ? ['beanBrews', beanId] : ['brews'],
    queryFn: () => beanId ? api.beanBrews(beanId) : api.listAllBrews()
  })
  const { data: beans } = useQuery({ queryKey: ['beans'], queryFn: api.listBeans })
  const { data: bean } = useQuery({
    queryKey: ['bean', beanId], queryFn: () => api.getBean(beanId as string), enabled: !!beanId
  })
  const { data: roasts } = useQuery({
    queryKey: beanId ? ['beanRoasts', beanId] : ['roasts'],
    queryFn: () => beanId ? api.beanRoasts(beanId) : api.listRoasts()
  })

  /** 曲线始终归属到具体豆子：从豆子详情进入时只看这一支豆 */
  const brewList = useMemo(
    () => (brews?.items ?? []).filter(b => !roastId || b.roastBatchId === selectedRoastId)
      .sort((a, b) => Date.parse(b.brewDate) - Date.parse(a.brewDate)),
    [brews, roastId, selectedRoastId]
  )
  const roastList = useMemo(
    () => (roasts?.items ?? []).filter(r => !beanId || r.beanId === beanId)
      .sort((a, b) => Date.parse(b.roastDate) - Date.parse(a.roastDate)),
    [roasts, beanId]
  )

  const selected = useMemo(
    () => brewList.find(b => b.id === selectedBrewId) ?? brewList[0],
    [brewList, selectedBrewId]
  )

  const selectedRoast = useMemo(
    () => roastList.find(r => r.id === selectedRoastId) ?? roastList[0],
    [roastList, selectedRoastId]
  )

  /** 对比曲线：同一支豆的上一杯 */
  const overlay = useMemo(() => {
    if (!selected) return undefined
    const sameBean = brewList.filter(b => b.beanId === selected.beanId)
    const idx = sameBean.findIndex(b => b.id === selected.id)
    const prev = idx >= 0 ? sameBean[idx + 1] : undefined
    if (!prev) return undefined
    return { label: '上杯注水', points: prev.curve.points, color: palette.textDim }
  }, [brewList, selected, palette.textDim])

  /** 对比批次：上一炉 */
  const roastOverlay = useMemo(() => {
    if (!selectedRoast) return undefined
    const sameBean = roastList.filter(r => r.beanId === selectedRoast.beanId)
    const idx = sameBean.findIndex(r => r.id === selectedRoast.id)
    const prev = idx >= 0 ? sameBean[idx + 1] : undefined
    if (!prev || !prev.curve?.points?.length) return undefined
    return { label: '上一炉', points: prev.curve.points, color: palette.textDim }
  }, [roastList, selectedRoast, palette.textDim])

  const brewStats = selected ? curveStats(selected.curve) : null
  const roastStats = roastCurveStats(selectedRoast?.curve?.points ?? [])
  const development = selectedRoast ? developmentSeconds(selectedRoast.events, selectedRoast.developmentSeconds) : undefined
  const displayBean = bean ?? beans?.items.find(item => item.id === (tab === 'brew' ? selected?.beanId : selectedRoast?.beanId))
  const removeRoast = async () => {
    if (!selectedRoast || deletingRoast) return
    setDeletingRoast(true)
    try {
      if (await confirmRoastDeletion(selectedRoast, queryClient)) {
        await Taro.redirectTo({ url: `/pages/bean/detail/index?id=${encodeURIComponent(selectedRoast.beanId)}` })
      }
    } finally { setDeletingRoast(false) }
  }

  return (
    <View className={`page curve-page ${themeClass}`}>
      <BackBar label="豆仓" fallback="/pages/home/index" />
      <View className="page__header">
        <Text className="page__title">{displayBean?.name ?? '曲线'}</Text>
        {displayBean && (
          <Text className="dim list-sub">
            {[displayBean.origin.country, displayBean.roaster].filter(Boolean).join(' · ')}
          </Text>
        )}
      </View>

      <View className="page__body">
        {/* 分段切换 */}
        <View className="segmented">
          <View
            className={tab === 'brew' ? 'segmented__item segmented__item--active' : 'segmented__item'}
            onClick={() => setTab('brew')}
          >
            <Text className="segmented__label">{roastId ? '本炉冲煮' : '冲煮曲线'} <Text className="curve-english">Brew</Text></Text>
          </View>
          <View
            className={tab === 'roast' ? 'segmented__item segmented__item--active' : 'segmented__item'}
            onClick={() => setTab('roast')}
          >
            <Text className="segmented__label">烘焙曲线 <Text className="curve-english">Roast</Text></Text>
          </View>
        </View>

        {tab === 'brew' ? (
          !selected ? (
            <View className="empty">还没有曲线数据，先记录一杯</View>
          ) : (
            <>
              <Text className="curve-filter-label">冲煮日期</Text>
              <ScrollView className="filters" scrollX>
                {brewList.map(b => (
                  <View
                    key={b.id}
                    className={
                      b.id === selected.id ? 'filter-chip filter-chip--active' : 'filter-chip'
                    }
                    onClick={() => setSelectedBrewId(b.id)}
                  >
                    {new Date(b.brewDate).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
                  </View>
                ))}
              </ScrollView>

              <View className="chart-box">
                <View className="curve-chart-heading">
                  <Text>{BREW_METHODS.find(m => m.id === selected.method)?.name ?? '冲煮曲线'}</Text>
                  <Text className="curve-caption">{selected.curve.source === 'plan' ? '计划曲线' : '冲煮曲线'}</Text>
                </View>
                <View className="stage-legend">
                  <LineLegend name="累计注水" color={palette.signal} />
                  <LineLegend name="流速" color={palette.stage.preinfusion} />
                  {overlay && <LineLegend name={overlay.label} color={overlay.color} dashed />}
                </View>
                <CurveChart
                  points={selected.curve.points}
                  stages={selected.curve.stages}
                  height={260}
                  showFlow
                  overlays={overlay ? [overlay] : []}
                />
              <View className="stage-legend">
                {selected.curve.stages.map((s, i) => (
                  <View className="stage-legend__item" key={`${s.from}-${i}`}>
                    <View
                      className="stage-legend__dot"
                      style={{ background: palette.stage[s.stage] }}
                    />
                    <Text className="mute">{s.label}</Text>
                  </View>
                ))}
              </View>
              </View>

              {brewStats && <CurveMetrics rows={[
                { name: '总时长', value: durationLabel(brewStats.duration) },
                { name: '最终注水', value: `${brewStats.finalWeight} g` },
                { name: '平均流速', value: `${brewStats.avgFlow} g/s` }
              ]} />}

              <View className="curve-actions">
                {brewStats && <Text className="curve-caption">峰值流速 {brewStats.peakFlow} g/s · {selected.curve.points.length} 个采样点</Text>}
                <View
                  className="btn btn--ghost"
                  onClick={() => Taro.navigateTo({ url: `/pages/brew/detail/index?id=${selected.id}` })}
                >
                  查看完整详情
                </View>
              </View>
            </>
          )
        ) : !selectedRoast ? (
          <View className="empty">还没有烘焙批次记录</View>
        ) : (
          <>
            <Text className="curve-filter-label">烘焙批次</Text>

            <ScrollView className="filters" scrollX>
              {roastList.map(r => (
                <View
                  key={r.id}
                  className={
                    r.id === selectedRoast.id ? 'filter-chip filter-chip--active' : 'filter-chip'
                  }
                  onClick={() => setSelectedRoastId(r.id)}
                >
                  {r.batchNo}{r.roastLevel && ` · ${ROAST_LEVEL_LABELS[r.roastLevel]}`}
                </View>
              ))}
            </ScrollView>

            {displayBean?.kind === 'green' && selectedRoast.completed && <PeakWindowCard key={selectedRoast.id} bean={displayBean} roastBatch={selectedRoast} />}

            <View className="chart-box">
              <View className="curve-chart-heading">
                <Text>炉次曲线 <Text className="curve-english">Roast profile</Text></Text>
                {selectedRoast.roaster && <Text className="curve-caption">{selectedRoast.roaster}</Text>}
              </View>
              <View className="stage-legend">
                <LineLegend name="豆温 BT" color={palette.signal} />
                <LineLegend name="环境温 ET" color={palette.amber} />
                <LineLegend name="升温率 RoR" color={theme === 'light' ? '#963955' : '#e08ba8'} dashed />
                {roastOverlay && <LineLegend name={roastOverlay.label} color={roastOverlay.color} dashed />}
              </View>
              <RoastCurveChart
                points={selectedRoast.curve?.points ?? []}
                events={selectedRoast.events}
                height={280}
                developmentSeconds={development}
                overlays={roastOverlay ? [roastOverlay] : []}
              />
              <View className="stage-legend curve-caption">
                <Text>脱水 {selectedRoast.phaseRatio?.drying ?? 0}%</Text>
                <Text>梅纳 {selectedRoast.phaseRatio?.maillard ?? 0}%</Text>
                <Text>发展 {selectedRoast.phaseRatio?.development ?? 0}%</Text>
              </View>
            </View>

            <CurveMetrics rows={[
              { name: '总时长', value: durationLabel(selectedRoast.totalSeconds) },
              { name: '下豆温度', value: `${selectedRoast.events.find(event => event.type === 'drop')?.temperature ?? '—'} °C` },
              { name: '发展比 DTR', value: development == null ? '未记录' : `${selectedRoast.dtrPercent}%` },
              { name: '发展时长', value: development == null ? '未记录' : durationLabel(development) }
            ]} />

            <View className="curve-actions">
              {displayBean?.kind === 'green' && selectedRoast.completed && <>
                <View className="btn btn--primary" onClick={() => Taro.navigateTo({
                  url: `/pages/brew/bean/index?beanId=${selectedRoast.beanId}&roastBatchId=${selectedRoast.id}`
                })}>用这炉冲煮</View>
                <View className="btn btn--ghost" onClick={() => Taro.navigateTo({
                  url: `/pages/bean/rest/index?beanId=${selectedRoast.beanId}&roastBatchId=${selectedRoast.id}`
                })}>养豆事件</View>
              </>}
              {roastingEnabled && <Button className="btn btn--ghost" style={{ color: 'var(--text)' }} disabled={deletingRoast}
                onClick={() => void Taro.navigateTo({ url: `/pages/roast/edit/index?beanId=${selectedRoast.beanId}&id=${selectedRoast.id}` })}>更正炉次</Button>}
              <Button className="btn btn--ghost danger" style={{ color: 'var(--danger)' }} disabled={deletingRoast} onClick={() => void removeRoast()}>{deletingRoast ? '处理中…' : '删除炉次'}</Button>
            </View>

            <View className="block">
              <Text className="section-title">烘焙指标</Text>
              <View className="panel">
                {[
                  {
                    label: '投豆 / 出豆',
                    value: `${selectedRoast.greenGrams}g → ${selectedRoast.outGrams}g`
                  },
                  { label: '失重率', value: `${selectedRoast.weightLossPercent}%` },
                  {
                    label: '总时长',
                    value: `${Math.floor(selectedRoast.totalSeconds / 60)}:${String(
                      selectedRoast.totalSeconds % 60
                    ).padStart(2, '0')}`
                  },
                  { label: '发展比 DTR', value: development == null ? '未记录' : `${selectedRoast.dtrPercent}%` },
                  { label: '峰值豆温', value: `${roastStats.maxBt}℃` },
                  { label: '峰值 RoR', value: `${roastStats.peakRor}℃/min` },
                  {
                    label: '阶段占比',
                    value: `脱水 ${selectedRoast.phaseRatio.drying}% · 梅纳 ${selectedRoast.phaseRatio.maillard}% · 发展 ${selectedRoast.phaseRatio.development}%`
                  }
                ].map(row => (
                  <View className="data-row" key={row.label}>
                    <Text className="data-row__label">{row.label}</Text>
                    <Text className="data-row__value">{row.value}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View className="block">
              <View className="block__head"><Text className="section-title">事件标记</Text>
                {roastingEnabled && <Button className="btn btn--ghost" onClick={() => void Taro.navigateTo({ url: `/pages/roast/edit/index?beanId=${selectedRoast.beanId}&id=${selectedRoast.id}&events=1` })}>补充事件节点</Button>}
              </View>
              <View className="panel panel--flush">
                {selectedRoast.events.map((e, i) => (
                  <View className={i > 0 ? 'list-row list-row--bordered' : 'list-row'} key={e.type}>
                    <Text className="list-row__title">{ROAST_EVENT_LABELS[e.type]}</Text>
                    <View className="list-row__side">
                      <Text className="mono list-row__meta">
                        {Math.floor(e.atSecond / 60)}:{String(e.atSecond % 60).padStart(2, '0')}
                      </Text>
                      <Text className="mono list-row__meta">{e.temperature}℃</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          </>
        )}
      </View>
    </View>
  )
}
