import ActionBar from '../../../components/action-bar'
import { useEffect, useMemo, useState } from 'react'
import { Button, View, Text, Input, Picker, Switch } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../services'
import { ROAST_EVENT_LABELS, ROAST_LEVEL_OPTIONS } from '../../../domain/types'
import type { RoastBatch, RoastBatchPayload, RoastEvent } from '../../../domain/types'
import { computeRoastMetrics, developmentSeconds, generateRoastCurve } from '../../../domain/curve/roast'
import { useResolvedTheme } from '../../../store/useTheme'
import { useRoasting } from '../../../store/useRoasting'
import BackBar from '../../../components/back-bar'
import ChoiceGrid from '../../../components/choice-grid'
import { NumberControl, DurationControl } from '../../../components/parameter-control'

import './index.scss'

type OptionalEventType = 'dryEnd' | 'firstCrack' | 'firstCrackDense' | 'secondCrack'

const pad = (value: number) => String(value).padStart(2, '0')

/** 秒 → 分:秒 */
function toMMSS(total: number) {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** 分:秒 或 纯秒 → 秒 */
function parseTime(v: string): number {
  const t = v.trim()
  if (!t) return 0
  if (t.includes(':')) {
    const [m, s] = t.split(':')
    return Number(m || 0) * 60 + Number(s || 0)
  }
  return Number(t) || 0
}

export default function RoastEditPage() {
  const { themeClass } = useResolvedTheme()
  const roastingEnabled = useRoasting(s => s.enabled)
  const router = Taro.useRouter()
  const presetBeanId = router.params.beanId as string | undefined
  const roastId = router.params.id
  const queryClient = useQueryClient()

  const { data: existing, isError } = useQuery({
    queryKey: ['roast', roastId], queryFn: () => api.getRoast(roastId as string), enabled: !!roastId
  })
  const { data: beans } = useQuery({ queryKey: ['beans'], queryFn: api.listBeans })
  const { data: presetBean } = useQuery({
    queryKey: ['bean', presetBeanId],
    queryFn: () => api.getBean(presetBeanId as string),
    enabled: !!presetBeanId
  })
  const { data: equipmentList } = useQuery({
    queryKey: ['equipment'],
    queryFn: api.listEquipment
  })

  const [beanId, setBeanId] = useState(presetBeanId || '')
  const [openedAt] = useState(() => new Date())
  const [roastDay, setRoastDay] = useState(
    () => `${openedAt.getFullYear()}-${pad(openedAt.getMonth() + 1)}-${pad(openedAt.getDate())}`
  )
  const [roastTime, setRoastTime] = useState(
    () => `${pad(openedAt.getHours())}:${pad(openedAt.getMinutes())}`
  )
  const [batchNo, setBatchNo] = useState(() => `${roastDay.replace(/-/g, '')}-A`)
  const [submissionId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const [saving, setSaving] = useState(false)
  const [roaster, setRoaster] = useState('')
  const [greenGrams, setGreenGrams] = useState('500')
  const [outGrams, setOutGrams] = useState('425')
  const [totalTime, setTotalTime] = useState('8:32')
  const [chargeTemp, setChargeTemp] = useState('205')
  const [dryEndTime, setDryEndTime] = useState('4:00')
  const [dryEndTemp, setDryEndTemp] = useState('158')
  const [fcTime, setFcTime] = useState('5:48')
  const [fcTemp, setFcTemp] = useState('201')
  const [dropTemp, setDropTemp] = useState('216')
  const [editEvents, setEditEvents] = useState(!roastId || router.params.events === '1')
  const [enabledEvents, setEnabledEvents] = useState<Record<OptionalEventType, boolean>>({ dryEnd: true, firstCrack: true, firstCrackDense: false, secondCrack: false })
  const [denseTime, setDenseTime] = useState('0:00')
  const [denseTemp, setDenseTemp] = useState('0')
  const [secondTime, setSecondTime] = useState('0:00')
  const [secondTemp, setSecondTemp] = useState('0')
  const [manualDevelopment, setManualDevelopment] = useState('0:00')
  /** 每炉的烘焙度（生豆分多炉时各炉独立） */
  const [roastLevel, setRoastLevel] = useState<
    NonNullable<RoastBatchPayload['roastLevel']>
  >('light')
  const [loaded, setLoaded] = useState(false)
  const fillEventFields = (record: RoastBatch) => {
    const date = new Date(record.roastDate)
    setRoastDay(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`)
    setRoastTime(`${pad(date.getHours())}:${pad(date.getMinutes())}`)
    setTotalTime(toMMSS(record.totalSeconds))
    const event = (type: RoastEvent['type']) => record.events.find(item => item.type === type)
    setChargeTemp(String(event('charge')?.temperature ?? 0))
    setDropTemp(String(event('drop')?.temperature ?? 0))
    setDryEndTime(toMMSS(event('dryEnd')?.atSecond ?? 0))
    setDryEndTemp(String(event('dryEnd')?.temperature ?? 0))
    setFcTime(toMMSS(event('firstCrack')?.atSecond ?? 0))
    setFcTemp(String(event('firstCrack')?.temperature ?? 0))
    setDenseTime(toMMSS(event('firstCrackDense')?.atSecond ?? 0))
    setDenseTemp(String(event('firstCrackDense')?.temperature ?? 0))
    setSecondTime(toMMSS(event('secondCrack')?.atSecond ?? 0))
    setSecondTemp(String(event('secondCrack')?.temperature ?? 0))
    setEnabledEvents({ dryEnd: !!event('dryEnd'), firstCrack: !!event('firstCrack'), firstCrackDense: !!event('firstCrackDense'), secondCrack: !!event('secondCrack') })
    setManualDevelopment(toMMSS(developmentSeconds(record.events, record.developmentSeconds) ?? 0))
  }
  useEffect(() => {
    if (!existing || loaded) return
    setBeanId(existing.beanId)
    setBatchNo(existing.batchNo)
    setRoaster(existing.roaster)
    setGreenGrams(String(existing.greenGrams))
    setOutGrams(String(existing.outGrams))
    if (existing.roastLevel) setRoastLevel(existing.roastLevel)
    fillEventFields(existing)
    setLoaded(true)
  }, [existing, loaded])

  /** 烘焙入口仅对生豆开放 —— 成品豆直接冲煮 */
  const greenBeans = (beans?.items ?? []).filter(b => b.kind === 'green')
  if (presetBean?.kind === 'green' && !greenBeans.some(b => b.id === presetBean.id)) {
    greenBeans.unshift(presetBean)
  }

  const roasters = useMemo(
    () => (equipmentList?.items ?? []).filter(e => e.type === 'roaster'),
    [equipmentList]
  )

  const optionalEvents: { type: OptionalEventType; time: string; setTime: (value: string) => void; temperature: string; setTemperature: (value: string) => void }[] = [
    { type: 'dryEnd', time: dryEndTime, setTime: setDryEndTime, temperature: dryEndTemp, setTemperature: setDryEndTemp },
    { type: 'firstCrack', time: fcTime, setTime: setFcTime, temperature: fcTemp, setTemperature: setFcTemp },
    { type: 'firstCrackDense', time: denseTime, setTime: setDenseTime, temperature: denseTemp, setTemperature: setDenseTemp },
    { type: 'secondCrack', time: secondTime, setTime: setSecondTime, temperature: secondTemp, setTemperature: setSecondTemp }
  ]
  const previewDevelopment = enabledEvents.firstCrack && parseTime(fcTime) > 0
    ? Math.max(0, parseTime(totalTime) - parseTime(fcTime)) : parseTime(manualDevelopment)

  const save = async () => {
    if (saving || !roastingEnabled) return
    const bean = greenBeans.find(item => item.id === beanId)
    if (!bean && !existing) {
      Taro.showToast({ title: '请选择生豆', icon: 'none' })
      return
    }
    const total = parseTime(totalTime)
    const timestamp = new Date(`${roastDay}T${roastTime}:00`)
    if (!batchNo.trim() || (editEvents &&
      (!Number.isInteger(total) || total <= 0 || !Number.isFinite(timestamp.getTime())))) {
      Taro.showToast({ title: '请填写炉号、下豆时间和有效总时长', icon: 'none' })
      return
    }
    const marked = optionalEvents.filter(event => enabledEvents[event.type]).map(event => ({
      type: event.type, atSecond: parseTime(event.time), temperature: Number(event.temperature)
    }))
    if (editEvents) {
      let previous = 0
      for (const event of marked) {
        if (!Number.isInteger(event.atSecond) || event.atSecond <= previous || event.atSecond >= total || !Number.isFinite(event.temperature) || event.temperature <= 0) {
          void Taro.showToast({ title: `${ROAST_EVENT_LABELS[event.type]}须填写有效时间和温度，节点按先后顺序记录`, icon: 'none' })
          return
        }
        previous = event.atSecond
      }
      if (!Number.isInteger(previewDevelopment) || previewDevelopment <= 0 || previewDevelopment > total) {
        void Taro.showToast({ title: '请填写有效的发展时长，不得超过总时长', icon: 'none' })
        return
      }
      if (!Number.isFinite(Number(dropTemp)) || Number(dropTemp) <= 0) {
        void Taro.showToast({ title: '请填写下豆温度', icon: 'none' })
        return
      }
    }
    const events: RoastEvent[] = editEvents ? [
      ...(Number(chargeTemp) > 0 ? [{ type: 'charge' as const, atSecond: 0, temperature: Number(chargeTemp) }] : []),
      ...(existing?.events.filter(event => event.type === 'turningPoint') ?? []),
      ...marked,
      { type: 'drop' as const, atSecond: total, temperature: Number(dropTemp) }
    ].sort((a, b) => a.atSecond - b.atSecond) : existing?.events ?? []

    const green = Number(greenGrams) || 0
    const out = Number(outGrams) || 0
    if (!Number.isFinite(green) || green <= 0) {
      Taro.showToast({ title: '投豆克数须为正数', icon: 'none' })
      return
    }
    if (!Number.isFinite(out) || out <= 0) {
      Taro.showToast({ title: '出豆克数须为正数', icon: 'none' })
      return
    }
    if (out > green) {
      Taro.showToast({ title: '出豆克数不能大于投豆克数', icon: 'none' })
      return
    }

    const metrics = computeRoastMetrics({
      greenGrams: green,
      outGrams: out,
      totalSeconds: total,
      developmentSeconds: previewDevelopment,
      events
    })

    // 提交载荷：curve 在请求体里是**采样点数组**（不是读取时的对象形态），
    // 所以这里不能用 Partial<RoastBatch> —— 那是读取响应的类型。
    const payload: RoastBatchPayload = {
      beanId,
      batchNo: batchNo.trim(),
      submissionId,
      roaster: roaster.trim() || '未指定烘豆机',
      greenGrams: green,
      outGrams: out,
      totalSeconds: total,
      developmentSeconds: previewDevelopment,
      events,
      ...metrics,
      curve: generateRoastCurve(events, total),
      roastLevel,
      roastDate: timestamp.toISOString()
    }

    setSaving(true)
    try {
      if (existing) {
        await api.updateRoast(existing.id, {
          batchNo: payload.batchNo, roaster: payload.roaster,
          greenGrams: green, outGrams: out, roastLevel,
          ...(editEvents ? {
            events, totalSeconds: total, developmentSeconds: previewDevelopment,
            roastDate: (() => {
              const date = new Date(existing.roastDate)
              const sameMinute = roastDay === `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` && roastTime === `${pad(date.getHours())}:${pad(date.getMinutes())}`
              return sameMinute ? existing.roastDate : payload.roastDate
            })(),
            ...(!existing.curve?.points?.length || existing.curve.source === 'keypoint' ? { curve: payload.curve } : {})
          } : {})
        })
      } else {
        await api.createRoast(payload)
      }
      void queryClient.invalidateQueries({ queryKey: ['roast', roastId] })
      void queryClient.invalidateQueries({ queryKey: ['bean', beanId] })
      void queryClient.invalidateQueries({ queryKey: ['beanRoasts', beanId] })
      void queryClient.invalidateQueries({ queryKey: ['beans'] })
      void queryClient.invalidateQueries({ queryKey: ['roasts'] })
      void queryClient.invalidateQueries({ queryKey: ['summary'] })
      Taro.showToast({ title: '已保存', icon: 'success' })
      await Taro.navigateBack()
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : '保存失败'
      Taro.showToast({ title: message, icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  if (!roastingEnabled || (roastId && !loaded)) {
    return (
      <View className={`page roast-edit ${themeClass}`}>
        <BackBar fallback="/pages/roast/list/index" />
        <View className="empty">{!roastingEnabled ? '烘豆功能已关闭，可在设置中重新开启。' : isError ? '读取炉次失败' : '加载中…'}</View>
      </View>
    )
  }

  return (
    <View className={`page roast-edit ${themeClass}`}>
      <BackBar fallback="/pages/roast/list/index" />
      <View className="page__header">
        <Text className="eyebrow">NEW ROAST</Text>
        <Text className="page__title">{existing ? '更正烘焙批次' : '添加烘焙批次'}</Text>
        {!existing && <Text className="dim list-sub">按事件打点保存，系统据此合成烘焙曲线</Text>}
      </View>

      <View className="page__body">
        {/* 豆子：烘焙入口仅对生豆开放 */}
        {!existing && <View className="block">
          <Text className="section-title">所属生豆</Text>
          {greenBeans.length ? (
            <ChoiceGrid label="所属生豆" value={beanId} onChange={setBeanId} singleColumn
              options={greenBeans.map(bean => ({ value: bean.id, label: bean.name }))} />
          ) : (
            <View className="empty empty--inline">
              没有可烘焙的生豆{'\n'}成品豆可直接冲煮，不需要烘焙
            </View>
          )}
        </View>}

        {/* 每炉烘焙度 */}
        <View className="block">
          <Text className="section-title">本炉烘焙度</Text>
          <ChoiceGrid label="本炉烘焙度" value={roastLevel} options={ROAST_LEVEL_OPTIONS} onChange={setRoastLevel} />
          <Text className="param__hint mute">
            同一批生豆可分多炉，每炉的烘焙度独立保存
          </Text>
        </View>

        {/* 批次 */}
        <View className="block">
          <Text className="section-title">批次</Text>
          <View className="form">
            <View className="form__row">
              <Text className="form__label">批次号</Text>
              <Input
                className="form__input"
                value={batchNo}
                onInput={e => setBatchNo(e.detail.value)}
              />
            </View>
            <View className="form__row roast-edit__roaster">
              <Text className="form__label">烘豆机</Text>
              <ChoiceGrid label="烘豆机" value={roaster} onChange={setRoaster}
                options={[{ value: '', label: '未指定' }, ...[...new Set([...roasters.map(item => item.name), ...(roaster ? [roaster] : [])])].map(name => ({ value: name, label: name }))]} />
              <Button className="roast-edit__equipment-link" onClick={() => void Taro.navigateTo({ url: '/pages/equipment/edit/index?type=roaster' })}>添加烘豆机 ›</Button>
            </View>
            <View className="form__row">
              <Text className="form__label">投豆量</Text>
              <NumberControl label="投豆量" value={Number(greenGrams)} onChange={value => setGreenGrams(String(value))}
                unit="g" min={0.1} step={0.1} max={20000} presets={[100, 250, 500]} />
            </View>
            <View className="form__row">
              <Text className="form__label">出豆量</Text>
              <NumberControl label="出豆量" value={Number(outGrams)} onChange={value => setOutGrams(String(value))}
                unit="g" min={0.1} step={0.1} max={20000} />
            </View>
          </View>
        </View>

        {/* 事件打点 */}
        <View className="block">
          <View className="block__head"><Text className="section-title">事件打点</Text>
            {existing && <Button className="btn btn--ghost" onClick={() => { if (editEvents) fillEventFields(existing); setEditEvents(value => !value) }}>{editEvents ? '取消更正事件' : '补充 / 更正事件'}</Button>}
          </View>
          <Text className="param__hint mute">事件按实际情况选填；记录一爆时自动计算发展时长，否则手动填写。</Text>
          {editEvents && <View className="form">
            <View className="form__row roast-edit__date-row">
              <Text className="form__label">下豆时间</Text>
              <View className="roast-edit__datetime">
                <Picker mode="date" value={roastDay} onChange={event => setRoastDay(String(event.detail.value))}>
                  <View className="roast-edit__date-value"><Text>{roastDay}</Text><View className="duration-control__chevron" ariaHidden /></View>
                </Picker>
                <Picker mode="time" value={roastTime} onChange={event => setRoastTime(String(event.detail.value))}>
                  <View className="roast-edit__date-value"><Text>{roastTime}</Text><View className="duration-control__chevron" ariaHidden /></View>
                </Picker>
              </View>
            </View>
            <View className="form__row">
              <Text className="form__label">投豆温度</Text>
              <NumberControl label="投豆温度" value={Number(chargeTemp)} onChange={value => setChargeTemp(String(value))} unit="℃" min={1} max={300} />
            </View>
            {optionalEvents.map(event => <View className="roast-edit__event" key={event.type}>
              <View className="roast-edit__event-heading">
                <Text className="roast-edit__event-title">{ROAST_EVENT_LABELS[event.type]}</Text>
                <Switch checked={enabledEvents[event.type]} color="var(--signal)" ariaLabel={`记录${ROAST_EVENT_LABELS[event.type]}`}
                  onChange={change => {
                    if (event.type === 'firstCrack' && !change.detail.value) setManualDevelopment(toMMSS(previewDevelopment))
                    setEnabledEvents(current => ({ ...current, [event.type]: change.detail.value }))
                  }} />
              </View>
              {enabledEvents[event.type] && <>
                <View className="form__row">
                  <Text className="form__label">时间</Text>
                  <DurationControl label={`${ROAST_EVENT_LABELS[event.type]}时间`} value={parseTime(event.time)} onChange={value => event.setTime(toMMSS(value))} min={1} max={3600} />
                </View>
                <View className="form__row">
                  <Text className="form__label">温度</Text>
                  <NumberControl label={`${ROAST_EVENT_LABELS[event.type]}温度`} value={Number(event.temperature)} onChange={value => event.setTemperature(String(value))} unit="℃" min={1} max={300} />
                </View>
              </>}
            </View>)}
            <View className="form__row">
              <Text className="form__label">下豆温度</Text>
              <NumberControl label="下豆温度" value={Number(dropTemp)} onChange={value => setDropTemp(String(value))} unit="℃" min={1} max={300} />
            </View>
            <View className="form__row">
              <Text className="form__label">总时长</Text>
              <DurationControl label="烘焙总时长" value={parseTime(totalTime)} onChange={value => setTotalTime(toMMSS(value))} min={1} max={3600} />
            </View>
          </View>}
          <View className="roast-edit__development">
            <View><Text className="section-title">发展时长</Text><Text className="param__hint dim">{enabledEvents.firstCrack ? '一爆开始至下豆，自动计算' : '未记录一爆时，独立填写发展时长'}</Text></View>
            {editEvents && !enabledEvents.firstCrack
              ? <DurationControl label="发展时长" value={previewDevelopment} onChange={value => setManualDevelopment(toMMSS(value))} min={1} max={Math.max(1, parseTime(totalTime))} />
              : <Text className="roast-edit__development-value">{previewDevelopment > 0 ? toMMSS(previewDevelopment) : '待补充'}</Text>}
            <Text className="param__hint">发展比 DTR {parseTime(totalTime) > 0 ? (previewDevelopment / parseTime(totalTime) * 100).toFixed(1) : '—'}%</Text>
          </View>
        </View>

        <ActionBar>
          <View className="btn btn--primary" onClick={saving ? undefined : save}>
            {saving ? '保存中…' : '保存批次'}
          </View>
        </ActionBar>
      </View>
    </View>
  )
}
