import ActionBar from '../../../components/action-bar'
import { useEffect, useMemo, useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import Taro, { useDidHide, useDidShow } from '@tarojs/taro'
import BackBar from '../../../components/back-bar'
import { clockText, defaultBrewRecipe, scaleBrewSteps } from '../../../domain/brewGuide'
import { METHOD_MAP, isPourOverMethod } from '../../../domain/methods'
import type { BrewAction } from '../../../domain/types'
import { useBrewDraft } from '../../../store/useBrewDraft'
import { useResolvedTheme } from '../../../store/useTheme'

import './index.scss'

const spiral = Array.from({ length: 72 }, (_, index) => {
  const part = index / 71
  const radius = part * 29
  const angle = part * 3.7 * Math.PI - Math.PI / 2
  return { left: `${50 + Math.cos(angle) * radius}%`, top: `${50 + Math.sin(angle) * radius}%` }
})

const ACTION_HINTS: Record<BrewAction, string> = {
  circle: '从中心向外缓慢绕圈',
  bloom: '绕圈润湿粉床',
  center: '向中心持续注水',
  wait: '等待水位下降',
  drawdown: '等待滴滤完成'
}

function PourIllustration({ action, progress }: { action: BrewAction; progress: number }) {
  const winding = action === 'circle' || action === 'bloom'
  const pouring = winding || action === 'center'
  const index = Math.max(0, Math.min(spiral.length - 1, Math.round(progress * (spiral.length - 1))))
  const position = winding ? spiral[index] : { left: '50%', top: '50%' }

  return (
    <View className="pour-demo">
      <View className="pour-demo__cup" role="img" aria-label={ACTION_HINTS[action]}>
        <View className="pour-demo__bed" />
        {winding && spiral.map((point, i) => (
          <View className={`pour-demo__trail${i <= index ? ' pour-demo__trail--poured' : ''}`} style={point} key={i} />
        ))}
        {pouring && (
            <View className={`pour-demo__drop${winding ? ' pour-demo__drop--moving' : ''}`} style={position}>
            <View className="pour-demo__ripple" style={{ transform: `scale(${0.75 + Math.sin(progress * Math.PI * 4) ** 2 * 0.5})` }} />
          </View>
        )}
        {winding && <Text className="pour-demo__still" aria-hidden>↻</Text>}
      </View>
      <Text className="timer__demo-label">{ACTION_HINTS[action]}</Text>
    </View>
  )
}

interface TimerState {
  bankedMs: number
  advancedMs: number
  startedAt?: number
}

const elapsedOf = (state: TimerState, now: number, totalMs: number) =>
  Math.min(Math.max(0, totalMs - state.advancedMs), state.bankedMs + (state.startedAt == null ? 0 : Math.max(0, now - state.startedAt)))

export default function BrewTimerPage() {
  const { themeClass } = useResolvedTheme()
  const { recipe, steps: plan, params, methodId, beanId } = useBrewDraft(state => state.draft)
  const setGuideElapsed = useBrewDraft(state => state.setGuideElapsed)
  const setSteps = useBrewDraft(state => state.setSteps)
  const handPour = isPourOverMethod(methodId)
  const steps = useMemo(() => recipe ? plan : scaleBrewSteps(defaultBrewRecipe(methodId), params.waterGrams, params.brewSeconds),
    [recipe, plan, methodId, params.waterGrams, params.brewSeconds])
  const [state, setState] = useState<TimerState>(() => ({ bankedMs: 0, advancedMs: 0, startedAt: Date.now() }))
  const [wallTime, setWallTime] = useState(Date.now)
  const [activePage, setActivePage] = useState(true)
  const [leaving, setLeaving] = useState(false)

  useDidShow(() => { setActivePage(true); setWallTime(Date.now()) })
  useDidHide(() => setActivePage(false))

  const total = steps[steps.length - 1]?.atSecond ?? 0
  const totalMs = total * 1000
  const elapsedMs = elapsedOf(state, wallTime, totalMs)
  const progressMs = state.advancedMs + elapsedMs
  const finished = progressMs >= totalMs
  const running = state.startedAt != null && !finished

  useEffect(() => {
    if (!running || !activePage) return
    const clock = setInterval(() => setWallTime(Date.now()), handPour ? 100 : 1000)
    return () => clearInterval(clock)
  }, [running, activePage, handPour])

  if (!beanId || !steps.length || !total) return (
    <View className={`page ${themeClass}`}>
      <BackBar fallback="/pages/brew/recipe/index" /><View className="empty">请先选择一个冲煮方案</View>
    </View>
  )

  const index = steps.findIndex(step => step.atSecond * 1000 > progressMs)
  const step = index < 0 ? steps[steps.length - 1] : steps[index]
  const previous = index > 0 ? steps[index - 1] : undefined
  const next = index >= 0 ? steps[index + 1] : undefined
  const start = previous?.atSecond ?? 0
  const grams = step.toGrams - (previous?.toGrams ?? 0)
  const remaining = Math.ceil((step.atSecond * 1000 - progressMs) / 1000)

  const toggle = () => {
    const now = Date.now()
    setWallTime(now)
    setState(current => current.startedAt == null
      ? { ...current, startedAt: now }
      : { ...current, bankedMs: elapsedOf(current, now, totalMs), startedAt: undefined })
  }

  const advance = () => {
    const now = Date.now()
    const elapsed = elapsedOf(state, now, totalMs)
    const currentEnd = steps.find(item => item.atSecond * 1000 > state.advancedMs + elapsed)?.atSecond
    if (currentEnd == null) return
    setWallTime(now)
    setState({ bankedMs: elapsed, advancedMs: currentEnd * 1000 - elapsed, startedAt: running ? now : undefined })
  }

  const finish = async () => {
    if (leaving) return
    const now = Date.now()
    const elapsed = elapsedOf(state, now, totalMs)
    setWallTime(now)
    setState(current => ({ ...current, startedAt: undefined, bankedMs: elapsed }))
    if (!recipe) setSteps(steps)
    setGuideElapsed(Math.round(elapsed / 1000))
    setLeaving(true)
    try {
      await Taro.navigateTo({ url: '/pages/brew/flavor/index' })
    } finally {
      setLeaving(false)
    }
  }

  return (
    <View className={`page brew-timer ${themeClass}`}>
      <BackBar fallback="/pages/brew/params/index" />
      <View className="page__header">
        <Text className="page__title">冲煮计时</Text>
        <Text className="timer__english">Brew Timer</Text>
      </View>
      <View className="page__body">
        <View className="timer__context"><Text>{METHOD_MAP[methodId].name}{recipe && ` · ${recipe.name}`}</Text><Text>{params.doseGrams} g / {params.waterGrams} g / {params.temperature} ℃</Text></View>
        <View className={`timer__hero${handPour ? '' : ' timer__hero--clock'}`}>
          <View className="timer__elapsed">
            <Text>已用时间</Text>
            <Text className="timer__clock">{clockText(elapsedMs / 1000)}</Text>
            <Text>计划总时长 {clockText(total)}</Text>
          </View>
          {handPour && <PourIllustration action={finished ? 'drawdown' : step.action ?? 'circle'} progress={finished ? 1 : (progressMs / 1000 - start) / (step.atSecond - start)} />}
        </View>
        <View className="timer__track" aria-hidden>
          {steps.map((item, i) => (
            <View key={i} className={`timer__span${i === index ? ' timer__span--current' : ''}`}
              style={{ flexGrow: item.atSecond - (steps[i - 1]?.atSecond ?? 0) }} />
          ))}
          <View className="timer__marker" style={{ left: `${progressMs / totalMs * 100}%` }} />
        </View>
        {finished ? <View className="timer__current"><Text className="section-title">冲煮完成</Text></View> : (
          <>
            <View className="timer__current">
              <View className="timer__stage-head">
                <View><Text className="timer__label">当前阶段</Text><Text className="section-title">{step.label}</Text></View>
                <Text className="timer__remaining">{running ? '剩 ' : '已暂停 · '}{clockText(remaining)}</Text>
              </View>
              {step.instruction && <Text className="timer__instruction">{step.instruction}</Text>}
              {handPour && <View className="timer__weights">
                <View><Text className="timer__label">本段加水</Text><Text>{grams} g</Text></View>
                <View><Text className="timer__label">秤上到</Text><Text>{step.toGrams} g</Text></View>
              </View>}
            </View>
            <View className="timer__next">
              <View><Text className="timer__label">下一段</Text><Text>{next?.label ?? '结束冲煮'}</Text></View>
              <View><Text className="timer__label">{clockText(step.atSecond)} 开始</Text>
                {handPour && next && <Text>本段加水 {next.toGrams - step.toGrams} g</Text>}
              </View>
            </View>
          </>
        )}
        <ActionBar className="timer__actions">
          {finished ? <Button className="btn btn--primary" disabled={leaving} onClick={() => void finish()}>记录风味</Button> : (
            <>
              <Button className="btn btn--ghost" disabled={leaving} onClick={() => void finish()}>结束</Button>
              <Button className="btn btn--ghost" onClick={advance}>下一步</Button>
              <Button className="btn btn--primary" onClick={toggle}>{running ? '暂停' : '继续'}</Button>
            </>
          )}
        </ActionBar>
      </View>
    </View>
  )
}
