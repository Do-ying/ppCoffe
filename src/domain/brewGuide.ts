import type { BrewAction, BrewCurve, BrewStep, CurveStage, Recipe } from './types'
import { METHOD_MAP } from './methods'

export const GUIDE_METHOD = 'pour_over_v60'

export const BREW_ACTIONS: Record<BrewAction, string> = {
  bloom: '闷蒸注水',
  circle: '绕圈注水',
  center: '中心注水',
  wait: '等待',
  drawdown: '滴滤'
}

export const isPour = (action: BrewAction) => action !== 'wait' && action !== 'drawdown'

export interface GuideStep {
  action: BrewAction
  seconds: number
  grams: number
  instruction?: string
}

const curveStage: Record<BrewAction, CurveStage> = {
  bloom: 'bloom', circle: 'extraction', center: 'extraction', wait: 'extraction', drawdown: 'drawdown'
}

export function toBrewSteps(steps: GuideStep[]): BrewStep[] {
  let seconds = 0
  let grams = 0
  return steps.map(step => ({
    atSecond: seconds += step.seconds,
    toGrams: grams = Number((grams + step.grams).toFixed(3)),
    label: BREW_ACTIONS[step.action],
    stage: curveStage[step.action],
    action: step.action,
    ...(step.instruction && { instruction: step.instruction })
  }))
}

export function fromBrewSteps(steps: BrewStep[]): GuideStep[] {
  let seconds = 0
  let grams = 0
  return steps.map((step, index) => {
    // 老版计划把闷蒸标在 0 秒，新版以每段结束时间为准。
    const end = index === 0 && step.atSecond === 0
      ? Math.min(8, Math.max(1, (steps[1]?.atSecond ?? 9) - 1))
      : step.atSecond
    const added = Math.max(0, Number((step.toGrams - grams).toFixed(3)))
    const result = {
      action: step.action ?? (added === 0 ? 'wait' : step.stage === 'bloom' ? 'bloom' : 'circle') as BrewAction,
      seconds: Math.max(1, end - seconds),
      grams: added,
      instruction: step.instruction
    }
    seconds = end
    grams = step.toGrams
    return result
  })
}

function builtin(id: string, name: string, notes: string, water: number, steps: GuideStep[]): Recipe {
  return {
    id, name, notes, method: GUIDE_METHOD, createdAt: '',
    params: { doseGrams: 15, waterGrams: water, temperature: 92, brewSeconds: steps.reduce((sum, step) => sum + step.seconds, 0) },
    steps: toBrewSteps(steps)
  }
}

export const BUILTIN_RECIPES = [
  builtin('v60_single', '单段注水', '闷蒸后用一段连续注水', 225, [
    { action: 'bloom', seconds: 12, grams: 34 },
    { action: 'wait', seconds: 23, grams: 0 },
    { action: 'circle', seconds: 55, grams: 191 },
    { action: 'drawdown', seconds: 45, grams: 0 }
  ]),
  builtin('v60_pulsed', '分段注水', '闷蒸、绕圈、中心注水和滴滤', 240, [
    { action: 'bloom', seconds: 12, grams: 36 },
    { action: 'wait', seconds: 23, grams: 0 },
    { action: 'circle', seconds: 30, grams: 108, instruction: '从中心向外缓慢绕圈' },
    { action: 'center', seconds: 30, grams: 96 },
    { action: 'drawdown', seconds: 70, grams: 0 }
  ])
]

const DEFAULT_STAGE_LABELS: Record<string, string[]> = {
  french_press: ['注水', '浸泡'],
  siphon: ['入粉注水', '萃取'],
  moka: ['上壶注水', '加热萃取'],
  espresso: ['预浸', '萃取'],
  aeropress: ['注水搅拌', '浸泡', '压滤'],
  fp: ['注水', '浸泡与压滤'],
  cold_brew: ['注水', '冷藏浸泡']
}

export function defaultBrewRecipe(methodId: string): Recipe {
  const method = METHOD_MAP[methodId]
  const source = methodId === 'espresso' ? method.defaultSteps.slice(1) : method.defaultSteps
  return {
    id: `${methodId}_default`, method: methodId, name: `${method.name.split(' · ').pop()}基础方案`, createdAt: '',
    params: { doseGrams: method.params.doseGrams.default, waterGrams: method.params.waterGrams.default,
      temperature: method.params.temperature.default, brewSeconds: method.params.brewSeconds.default },
    steps: source.map((step, index) => ({ ...step, label: DEFAULT_STAGE_LABELS[methodId]?.[index] ?? step.label }))
  }
}

export function builtInRecipesFor(methodId: string) {
  return methodId === GUIDE_METHOD ? BUILTIN_RECIPES : [defaultBrewRecipe(methodId)]
}

export function scaleBrewSteps(recipe: Recipe, totalWater: number, totalSeconds = recipe.params.brewSeconds): BrewStep[] {
  const stages = toBrewSteps(fromBrewSteps(recipe.steps)).map((step, index) => ({
    ...step, label: recipe.steps[index].label, stage: recipe.steps[index].stage
  }))
  const original = stages[stages.length - 1]?.toGrams ?? 0
  const originalSeconds = stages[stages.length - 1]?.atSecond ?? 0
  const seconds = Math.max(stages.length, totalSeconds ?? originalSeconds)
  const precision = Number.isInteger(totalWater) && stages.every(step => Number.isInteger(step.toGrams)) ? 1 : 10
  let end = 0
  return stages.map((step, index) => {
    end = Math.min(seconds - (stages.length - index - 1), Math.max(end + 1, Math.round(step.atSecond * seconds / originalSeconds)))
    return { ...step, atSecond: end,
      toGrams: original > 0 ? Math.round(step.toGrams * totalWater / original * precision) / precision : step.toGrams }
  })
}

export function clockText(seconds: number) {
  const value = Math.max(0, Math.floor(seconds))
  if (value >= 3600) return `${Math.floor(value / 3600)}:${clockText(value % 3600).padStart(5, '0')}`
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`
}

export function guideCurve(recipe: Recipe, steps: BrewStep[], elapsedSeconds?: number): BrewCurve {
  const stages = steps.map((step, i) => ({
    from: steps[i - 1]?.atSecond ?? 0,
    to: step.atSecond,
    label: step.label,
    stage: step.stage
  }))
  const plannedSeconds = steps[steps.length - 1]?.atSecond ?? 0
  const interval = Math.max(1, Math.ceil(plannedSeconds / 900))
  const points: BrewCurve['points'] = [{ t: 0, w: 0, flow: 0, stage: steps[0]?.stage ?? 'extraction' }]
  // 只在区间内线性注水，等待和滴滤保留水平段。
  for (const [index, span] of stages.entries()) {
    const startWeight = steps[index - 1]?.toGrams ?? 0
    const flow = (steps[index].toGrams - startWeight) / (span.to - span.from)
    for (let second = Math.min(span.from + interval, span.to); second > span.from; second = Math.min(second + interval, span.to)) {
      points.push({
        t: second,
        w: Math.round((startWeight + flow * (second - span.from)) * 100) / 100,
        flow: Math.round(flow * 100) / 100,
        stage: span.stage
      })
      if (second === span.to) break
    }
  }
  return {
    source: 'plan', points, stages,
    meta: { guide: { recipeId: recipe.id, name: recipe.name, plannedSeconds, elapsedSeconds } }
  }
}
