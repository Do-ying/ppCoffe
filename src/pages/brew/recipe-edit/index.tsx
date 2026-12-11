import ActionBar from '../../../components/action-bar'
import { useRef, useState } from 'react'
import { Button, Input, Picker, Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import BackBar from '../../../components/back-bar'
import { NumberControl, DurationControl } from '../../../components/parameter-control'
import { BREW_ACTIONS, GUIDE_METHOD, builtInRecipesFor, clockText, fromBrewSteps, isPour, scaleBrewSteps, toBrewSteps, type GuideStep } from '../../../domain/brewGuide'
import { METHOD_MAP, validateParams } from '../../../domain/methods'
import type { BrewAction, Recipe } from '../../../domain/types'
import { api } from '../../../services'
import { useResolvedTheme } from '../../../store/useTheme'

import './index.scss'

const actions = Object.keys(BREW_ACTIONS) as BrewAction[]
type EditableStep = GuideStep & { key: number }

function RecipeForm({ source, editing, methodId }: { source?: Recipe; editing: boolean; methodId: string }) {
  const cache = useQueryClient()
  const method = METHOD_MAP[methodId]
  const templates = builtInRecipesFor(methodId)
  const defaults = templates[templates.length - 1].params
  const nextKey = useRef(source?.steps.length ?? 0)
  const working = useRef(false)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(source ? `${source.name}${editing ? '' : ' 副本'}` : '')
  const [dose, setDose] = useState(String(source?.params.doseGrams ?? defaults.doseGrams))
  const [water, setWater] = useState(String(source?.params.waterGrams ?? defaults.waterGrams))
  const [temperature, setTemperature] = useState(String(source?.params.temperature ?? defaults.temperature))
  const [notes, setNotes] = useState(source?.notes ?? '')
  const [steps, setSteps] = useState<EditableStep[]>(() =>
    fromBrewSteps(source ? scaleBrewSteps(source, source.params.waterGrams ?? Number(water)) : []).map((step, key) => ({ ...step, key }))
  )
  const seconds = steps.reduce((sum, step) => sum + step.seconds, 0)
  const grams = Number(steps.reduce((sum, step) => sum + step.grams, 0).toFixed(3))
  const ratio = Number(dose) > 0 && Number(water) > 0 ? Number((Number(water) / Number(dose)).toFixed(2)) : undefined

  const setStep = (index: number, update: Partial<GuideStep>) =>
    setSteps(current => current.map((step, i) => (i === index ? { ...step, ...update } : step)))

  const moveStep = (index: number, offset: number) => setSteps(current => {
    const next = [...current]
    const [step] = next.splice(index, 1)
    next.splice(index + offset, 0, step)
    return next
  })

  const applyTemplate = (recipe: Recipe) => {
    if (!name.trim()) setName(`${recipe.name} 副本`)
    setDose(String(recipe.params.doseGrams))
    setWater(String(recipe.params.waterGrams))
    setTemperature(String(recipe.params.temperature))
    setSteps(fromBrewSteps(scaleBrewSteps(recipe, recipe.params.waterGrams!)).map(step => ({ ...step, key: nextKey.current++ })))
  }

  const save = async () => {
    if (working.current) return
    const params = { ...source?.params, doseGrams: Number(dose), waterGrams: Number(water), temperature: Number(temperature), brewSeconds: seconds, ratio }
    const range = validateParams(methodId, params).find(issue => issue.severity === 'error')
    const maxSeconds = methodId === 'cold_brew' ? 86400 : 3600
    const error = !name.trim() ? '请填写方案名称'
      : !ratio || Number(dose) > 2000 || !Number.isFinite(Number(water)) || Number(water) > 10000 ? '请填写有效的粉量和总水量'
      : !temperature.trim() || !Number.isFinite(Number(temperature)) || Number(temperature) < 1 || Number(temperature) > 100 ? '请输入 1–100 ℃ 的水温'
      : !steps.length ? '请添加至少一个注水步骤'
      : steps.some(step => !Number.isInteger(step.seconds) || step.seconds <= 0) ? '每段时长须为正整数'
      : seconds > maxSeconds ? `方案总时长须在 ${maxSeconds / 3600} 小时以内`
      : steps.some(step => isPour(step.action) && (!Number.isFinite(step.grams) || step.grams <= 0)) ? '注水步骤须填写正数克数'
      : Math.abs(grams - Number(water)) > 0.000001 ? '各段加水量之和须与总水量一致'
      : range ? `${range.label}超出${method.name}允许范围`
      : undefined
    if (error) {
      void Taro.showToast({ title: error, icon: 'none' })
      return
    }
    working.current = true
    setBusy(true)
    const data = {
      name: name.trim(), method: methodId, notes: notes.trim(),
      params,
      steps: toBrewSteps(steps.map(step => ({ ...step, instruction: step.instruction?.trim() })))
    }
    try {
      const saved = editing && source ? await api.updateRecipe(source.id, data) : await api.createRecipe(data)
      cache.setQueryData(['recipe', saved.id], saved)
      await cache.invalidateQueries({ queryKey: ['recipes', methodId] })
      void Taro.showToast({ title: '方案已保存', icon: 'success' })
      await Taro.navigateBack().catch(() => Taro.redirectTo({ url: '/pages/brew/recipe/index' }))
    } catch (cause) {
      void Taro.showToast({ title: cause instanceof Error ? cause.message : '保存方案失败', icon: 'none' })
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!source || working.current) return
    const answer = await Taro.showModal({ title: '删除冲煮方案', content: `删除「${source.name}」？已保存的冲煮记录仍可查看。` })
    if (!answer.confirm || working.current) return
    working.current = true
    setBusy(true)
    try {
      await api.deleteRecipe(source.id)
      await cache.invalidateQueries({ queryKey: ['recipes', methodId] })
      cache.removeQueries({ queryKey: ['recipe', source.id], exact: true })
      await Taro.navigateBack()
    } catch {
      void Taro.showToast({ title: '删除方案失败', icon: 'none' })
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  const params = [
    { label: '粉量', value: dose, change: setDose, unit: 'g' },
    { label: '总水量', value: water, change: setWater, unit: 'g' },
    { label: '水温', value: temperature, change: setTemperature, unit: '℃' }
  ]

  return (
    <View className="page__body">
      {!editing && !source && (
        <Picker mode="selector" range={templates.map(recipe => recipe.name)} onChange={event => {
          const recipe = templates[Number(event.detail.value)]
          if (recipe) applyTemplate(recipe)
        }}>
          <View className="recipe-edit__template"><Text>从内置方案带入</Text><Text>›</Text></View>
        </Picker>
      )}
      <Text className="section-title">基本参数</Text>
      <View className="recipe-edit__group">
        <View className="recipe-edit__row">
          <Text>方案名称</Text>
          <Input aria-label="方案名称" className="recipe-edit__input" value={name} maxlength={128} placeholder="给方案起个名字" onInput={e => setName(e.detail.value)} />
        </View>
        <View className="recipe-edit__row"><Text>适用方式</Text><Text>{method.name}</Text></View>
        {params.map(field => <View className="recipe-edit__row" key={field.label}>
          <Text>{field.label}</Text>
          <NumberControl label={field.label} value={Number(field.value)} onChange={value => field.change(String(value))} unit={field.unit}
            min={field.label === '粉量' ? 0.1 : 1} max={field.label === '水温' ? 100 : field.label === '粉量' ? 2000 : 10000} step={field.label === '水温' ? 1 : 0.1} />
        </View>)}
        <View className="recipe-edit__row"><Text>粉水比</Text><Text>{ratio ? `1 : ${ratio}` : '待填写'}</Text></View>
      </View>
      {steps.length > 0 && <View className="recipe-edit__step-summary">
        <Text>{steps.length} 段 · {clockText(seconds)} · {grams} g</Text>
        <Button className="recipe-edit__link" onClick={() => void Taro.pageScrollTo({ selector: '.recipe-edit__steps', duration: 180 })}>查看步骤 ›</Button>
      </View>}
      <View className="block recipe-edit__steps">
        <View className="block__head"><Text className="section-title">冲煮步骤</Text>
          <Button className="recipe-edit__link" onClick={() => {
            const key = nextKey.current++
            const step: EditableStep = { key, action: steps.length ? 'circle' : 'bloom', seconds: steps.length ? 30 : 12, grams: 0 }
            setSteps(current => [...current, step])
          }}>＋ 添加步骤</Button>
        </View>
        {steps.length === 0 && <View className="empty empty--inline">添加第一段，填写动作、时长和本段加水量</View>}
        {steps.map((step, i) => (
          <View className="recipe-edit__step" key={step.key}>
            <View className="recipe-edit__step-title">
              <Picker className="recipe-edit__action-picker" mode="selector" range={actions.map(action => BREW_ACTIONS[action])}
                value={actions.indexOf(step.action)} onChange={e => {
                const action = actions[Number(e.detail.value)]
                if (action) setStep(i, { action, grams: isPour(action) ? step.grams : 0 })
              }}>
                <View className="recipe-edit__action"><Text>{i + 1}. {BREW_ACTIONS[step.action]}</Text><Text>⌄</Text></View>
              </Picker>
              <View className="recipe-edit__step-tools">
                <Button aria-label={`上移第 ${i + 1} 段`} disabled={i === 0} onClick={() => moveStep(i, -1)}>↑</Button>
                <Button aria-label={`下移第 ${i + 1} 段`} disabled={i === steps.length - 1} onClick={() => moveStep(i, 1)}>↓</Button>
                <Button aria-label={`删除第 ${i + 1} 段`} onClick={() => setSteps(current => current.filter(item => item.key !== step.key))}>删除</Button>
              </View>
            </View>
            <View className="recipe-edit__row">
              <Text>时长</Text>
              <DurationControl label={`第 ${i + 1} 段时长`} value={step.seconds} min={1}
                max={methodId === 'cold_brew' ? 86400 : 3600} onChange={seconds => setStep(i, { seconds })} />
            </View>
            <View className="recipe-edit__row">
              <Text>本段加水</Text>
              <NumberControl label={`第 ${i + 1} 段加水量`} value={step.grams} disabled={!isPour(step.action)}
                max={10000} step={0.1} unit="g" onChange={grams => setStep(i, { grams })} />
            </View>
            <Input aria-label={`第 ${i + 1} 段操作提示`} className="recipe-edit__hint" value={step.instruction ?? ''} maxlength={200} placeholder="操作提示（可选）" onInput={e => setStep(i, { instruction: e.detail.value })} />
          </View>
        ))}
      </View>
      <View className="recipe-edit__totals">
        <View><Text>计划总时长</Text><Text className="recipe-edit__total">{clockText(seconds)}</Text></View>
        <View><Text>步骤加水 / 总水量</Text><Text className={`recipe-edit__total${Math.abs(grams - Number(water)) > 0.000001 ? ' warn' : ''}`}>{grams} / {water || '—'} g</Text></View>
      </View>
      <Textarea aria-label="方案说明" className="recipe-edit__notes" value={notes} maxlength={500} placeholder="方案说明（可选）" onInput={e => setNotes(e.detail.value)} />
      <ActionBar className="actions recipe-edit__actions">
        <Button className="btn btn--primary" disabled={busy} onClick={() => void save()}>{busy ? '处理中…' : '保存方案'}</Button>
        {editing && <Button className="btn btn--ghost danger" disabled={busy} onClick={() => void remove()}>删除方案</Button>}
      </ActionBar>
    </View>
  )
}

export default function RecipeEditPage() {
  const { themeClass } = useResolvedTheme()
  const route = Taro.useRouter()
  const [{ id, copy, method }] = useState(() => ({ ...route.params }))
  const methodId = method && METHOD_MAP[method] ? method : GUIDE_METHOD
  const sourceId = id || copy
  const builtIn = !id && builtInRecipesFor(methodId).find(recipe => recipe.id === copy)
  const query = useQuery({
    queryKey: ['recipe', sourceId],
    queryFn: () => api.getRecipe(sourceId!),
    enabled: !!sourceId && !builtIn
  })
  const source = builtIn || query.data
  return (
    <View className={`page recipe-edit ${themeClass}`}>
      <BackBar fallback="/pages/brew/recipe/index" />
      <View className="page__header">
        <Text className="page__title">{id ? '编辑冲煮方案' : '新建冲煮方案'}</Text>
        <Text className="recipe-edit__en">{id ? 'Edit Brew Plan' : 'New Brew Plan'}</Text>
      </View>
      {sourceId && !source
        ? <View className="page__body"><View className="empty">{query.isError ? '读取冲煮方案失败' : '正在读取方案…'}</View></View>
        : <RecipeForm key={sourceId ?? 'new'} source={source} editing={!!id} methodId={source?.method ?? methodId} />}
    </View>
  )
}
