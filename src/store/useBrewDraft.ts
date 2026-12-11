import { conflictingFlavor, type FlavorChoice } from '../domain/flavor'
import { create } from 'zustand'
import type {
  BrewImage,
  BrewParams,
  BrewStep,
  FlavorAxes,
  Recipe,
  TempStage
} from '../domain/types'
import { BREW_METHODS, calcRatio } from '../domain/methods'
import { generatePlanCurve } from '../domain/curve/generate'
import { defaultBrewRecipe, guideCurve, scaleBrewSteps } from '../domain/brewGuide'
import { chartPalette } from '../styles/colors'

/**
 * 冲煮草稿状态
 *
 * 跨页面共享（方式选择 → 参数 → 曲线 → 风味 → 保存），
 * 放在 Zustand 而非页面 state，避免小程序端 setData 频繁传递大对象。
 */

export interface BrewDraft {
  /** 当前选择的冲煮方式 id */
  methodId: string
  params: BrewParams
  steps: BrewStep[]
  recipe?: Recipe
  guideRatio?: number
  guideElapsedSeconds?: number
  axes: FlavorAxes
  descriptors: (FlavorChoice & { intensity: number; tempStage: TempStage })[]
  defects: { id: string; label: string; severity: number }[]
  tempStage: TempStage
  note: string
  /** 评鉴内容（长文本） */
  review: string
  /** 本次使用的器具 id */
  equipmentIds: string[]
  /** 附图 */
  images: BrewImage[]
  beanId?: string
  /** 关联的烘焙炉次（生豆必填；成品豆留空） */
  roastBatchId?: string
  /** 记录深度档位 */
  depth: 'quick' | 'standard' | 'cupping'
}

const defaultAxes: FlavorAxes = {
  acidity: 5,
  sweetness: 5,
  body: 5,
  flavor: 5,
  aftertaste: 5,
  balance: 5
}

const firstMethod = BREW_METHODS[0]

function initialParams(methodId: string): BrewParams {
  const method = BREW_METHODS.find(m => m.id === methodId) ?? firstMethod
  const dose = method.params.doseGrams?.default ?? 15
  const water = method.params.waterGrams?.default ?? 250
  const params: BrewParams = {
    doseGrams: dose,
    waterGrams: water,
    yieldGrams: method.params.yieldGrams?.default ?? Math.round(water * 0.9),
    brewSeconds: method.params.brewSeconds?.default ?? 165,
    temperature: method.params.temperature?.default ?? 93,
    pressureBar: method.params.pressureBar?.default,
    preinfusionSeconds: method.params.preinfusionSeconds?.default,
    grindSetting: method.params.grindSetting?.hint
  }
  params.ratio = calcRatio(params)
  return params
}

interface BrewDraftState {
  draft: BrewDraft
  /** 切换冲煮方式：重置参数为该方式默认值，并带出默认注水计划 */
  setMethod: (methodId: string) => void
  setRecipe: (recipe: Recipe) => void
  setGuideElapsed: (seconds?: number) => void
  setParam: (key: keyof BrewParams, value: number | string | undefined) => void
  setSteps: (steps: BrewStep[]) => void
  setAxis: (axis: keyof FlavorAxes, value: number) => void
  toggleDescriptor: (d: FlavorChoice, intensity?: number) => void
  setDescriptors: (items: FlavorChoice[]) => void
  toggleDefect: (d: { id: string; label: string }) => void
  setTempStage: (t: TempStage) => void
  setNote: (n: string) => void
  setReview: (r: string) => void
  toggleEquipment: (id: string) => void
  setEquipmentIds: (ids: string[]) => void
  addImage: (img: BrewImage) => void
  removeImage: (id: string) => void
  setBeanId: (id: string) => void
  setRoastBatchId: (id?: string) => void
  setDepth: (d: BrewDraft['depth']) => void
  reset: () => void
}

export const useBrewDraft = create<BrewDraftState>((set, get) => ({
  draft: {
    methodId: firstMethod.id,
    params: initialParams(firstMethod.id),
    steps: firstMethod.defaultSteps,
    axes: { ...defaultAxes },
    descriptors: [],
    defects: [],
    tempStage: 'warm',
    note: '',
    review: '',
    equipmentIds: [],
    images: [],
    depth: 'quick'
  },

  setMethod: methodId => {
    const method = BREW_METHODS.find(m => m.id === methodId)
    if (!method) return
    set({
      draft: {
        ...get().draft,
        methodId,
        params: initialParams(methodId),
        steps: method.defaultSteps,
        recipe: undefined,
        guideRatio: undefined,
        guideElapsedSeconds: undefined
      }
    })
  },

  setRecipe: recipe => {
    const params = { ...initialParams(recipe.method), ...recipe.params }
    const steps = scaleBrewSteps(recipe, params.waterGrams)
    params.ratio = calcRatio(params)
    params.brewSeconds = steps[steps.length - 1]?.atSecond ?? params.brewSeconds
    params.preinfusionSeconds = undefined
    set({ draft: { ...get().draft, methodId: recipe.method, recipe, params, steps, guideRatio: params.ratio, guideElapsedSeconds: undefined } })
  },

  setGuideElapsed: guideElapsedSeconds => set({ draft: { ...get().draft, guideElapsedSeconds } }),

  setParam: (key, value) => {
    const draft = get().draft
    const params = { ...draft.params, [key]: value } as BrewParams
    if (draft.recipe && key === 'doseGrams' && draft.guideRatio) {
      params.waterGrams = Math.round(params.doseGrams * draft.guideRatio * 10) / 10
    }
    params.ratio = calcRatio(params)
    const steps = draft.recipe ? scaleBrewSteps(draft.recipe, params.waterGrams, params.brewSeconds) : draft.steps
    const guideRatio = draft.recipe && key === 'waterGrams' && params.ratio > 0 ? params.ratio : draft.guideRatio
    set({ draft: { ...draft, params, steps, guideRatio } })
  },

  setSteps: steps => set({ draft: { ...get().draft, steps } }),

  setAxis: (axis, value) => {
    const draft = get().draft
    set({ draft: { ...draft, axes: { ...draft.axes, [axis]: value } } })
  },

  toggleDescriptor: (d, intensity = 6) => {
    const draft = get().draft
    const exists = draft.descriptors.some(x => x.id === d.id)
    if (!exists && conflictingFlavor(d, draft.descriptors)) return
    const descriptors = exists
      ? draft.descriptors.filter(x => x.id !== d.id)
      : [...draft.descriptors, { ...d, intensity, tempStage: draft.tempStage }]
    set({ draft: { ...draft, descriptors } })
  },

  setDescriptors: items => {
    const draft = get().draft
    const descriptors = items.map(item => draft.descriptors.find(current => current.id === item.id)
      ?? { ...item, intensity: 6, tempStage: draft.tempStage })
    set({ draft: { ...draft, descriptors } })
  },

  toggleDefect: d => {
    const draft = get().draft
    const exists = draft.defects.some(x => x.id === d.id)
    const defects = exists
      ? draft.defects.filter(x => x.id !== d.id)
      : [...draft.defects, { ...d, severity: 1 }]
    set({ draft: { ...draft, defects } })
  },

  setTempStage: tempStage => set({ draft: { ...get().draft, tempStage } }),

  setNote: note => set({ draft: { ...get().draft, note } }),

  setReview: review => set({ draft: { ...get().draft, review } }),

  toggleEquipment: id => {
    const draft = get().draft
    const equipmentIds = draft.equipmentIds.includes(id)
      ? draft.equipmentIds.filter(x => x !== id)
      : [...draft.equipmentIds, id]
    set({ draft: { ...draft, equipmentIds } })
  },

  addImage: img => {
    const draft = get().draft
    set({ draft: { ...draft, images: [...draft.images, img] } })
  },

  setEquipmentIds: equipmentIds => set({ draft: { ...get().draft, equipmentIds } }),

  removeImage: id => {
    const draft = get().draft
    set({ draft: { ...draft, images: draft.images.filter(x => x.id !== id) } })
  },

  setBeanId: beanId => set({ draft: { ...get().draft, beanId } }),

  setRoastBatchId: roastBatchId =>
    set({ draft: { ...get().draft, roastBatchId } }),

  setDepth: depth => set({ draft: { ...get().draft, depth } }),

  reset: () =>
    set({
      draft: {
        methodId: firstMethod.id,
        params: initialParams(firstMethod.id),
        steps: firstMethod.defaultSteps,
        axes: { ...defaultAxes },
        descriptors: [],
        defects: [],
        tempStage: 'warm',
        note: '',
        review: '',
        equipmentIds: [],
        images: [],
        depth: 'quick'
      }
    })
}))

/** 从草稿生成曲线（供曲线页与详情页复用） */
export function draftCurve(draft: BrewDraft) {
  if (draft.recipe) return guideCurve(draft.recipe, draft.steps, draft.guideElapsedSeconds)
  if (draft.guideElapsedSeconds != null) {
    return guideCurve({ ...defaultBrewRecipe(draft.methodId), name: '手动设置' }, draft.steps, draft.guideElapsedSeconds)
  }
  return generatePlanCurve(draft.steps, draft.params.brewSeconds)
}

/** 阶段色板（与设计令牌保持一致） */
export const STAGE_COLORS = { ...chartPalette('dark').stage }
