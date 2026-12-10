import ActionBar from '../../../components/action-bar'
import { useState } from 'react'
import { Button, Picker, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import BackBar from '../../../components/back-bar'
import { GUIDE_METHOD, builtInRecipesFor, clockText } from '../../../domain/brewGuide'
import { BREW_METHODS, METHOD_MAP } from '../../../domain/methods'
import type { Recipe } from '../../../domain/types'
import { api } from '../../../services'
import { useBrewDraft } from '../../../store/useBrewDraft'
import { useResolvedTheme } from '../../../store/useTheme'

import './index.scss'

const editPath = '/pages/brew/recipe-edit/index'
const english: Record<string, string> = { v60_single: 'Single Pour', v60_pulsed: 'Pulsed Pour' }

export default function RecipePage() {
  const { themeClass } = useResolvedTheme()
  const route = Taro.useRouter()
  const [fromBrew] = useState(route.params.from === 'brew')
  const draftMethod = useBrewDraft(state => state.draft.methodId)
  const [methodId, setMethodId] = useState(fromBrew ? draftMethod : GUIDE_METHOD)
  const builtins = builtInRecipesFor(methodId)
  const beanId = useBrewDraft(state => state.draft.beanId)
  const applyRecipe = useBrewDraft(state => state.setRecipe)
  const setMethod = useBrewDraft(state => state.setMethod)
  const cache = useQueryClient()
  const [selected, setSelected] = useState(() => builtins[builtins.length - 1].id)
  const [favoriting, setFavoriting] = useState<string>()
  const { data: bean } = useQuery({ queryKey: ['bean', beanId], queryFn: () => api.getBean(beanId!), enabled: fromBrew && !!beanId })
  const recipes = useQuery({ queryKey: ['recipes', methodId], queryFn: () => api.listRecipes(methodId) })
  const personal = [...(recipes.data?.items ?? [])].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
  const choice = [...builtins, ...personal].find(recipe => recipe.id === selected)
  const editUrl = `${editPath}?method=${methodId}`

  const favorite = async (recipe: Recipe) => {
    if (favoriting) return
    setFavoriting(recipe.id)
    try {
      const saved = await api.updateRecipe(recipe.id, { favorite: !recipe.favorite })
      cache.setQueryData(['recipes', methodId], { items: personal.map(item => item.id === saved.id ? saved : item) })
      cache.setQueryData(['recipe', saved.id], saved)
    } catch {
      void Taro.showToast({ title: '收藏更新失败', icon: 'none' })
    } finally {
      setFavoriting(undefined)
    }
  }

  const usePlan = () => {
    if (!choice || !beanId || !choice.steps.length) return
    applyRecipe(choice)
    void Taro.navigateTo({ url: '/pages/brew/params/index' })
  }

  const manual = () => {
    setMethod(methodId)
    void Taro.navigateTo({ url: '/pages/brew/params/index' })
  }

  const renderRecipe = (recipe: Recipe, builtin = false) => {
    const ratio = recipe.params.waterGrams && recipe.params.doseGrams
      ? `1 : ${Number((recipe.params.waterGrams / recipe.params.doseGrams).toFixed(2))}` : ''
    const duration = recipe.steps[recipe.steps.length - 1]?.atSecond ?? recipe.params.brewSeconds
    return (
      <View key={recipe.id} className={`recipe-card${fromBrew && selected === recipe.id ? ' recipe-card--active' : ''}`}>
        <Button
          className="recipe-card__pick"
          aria-pressed={fromBrew ? selected === recipe.id : undefined}
          onClick={fromBrew ? () => setSelected(recipe.id) : () => void Taro.navigateTo({
            url: `${editUrl}&${builtin ? 'copy' : 'id'}=${encodeURIComponent(recipe.id)}`
          })}
        >
          <View>
            <Text className="recipe-card__name">{recipe.name}</Text>
            {english[recipe.id] && <Text className="recipe-en">{english[recipe.id]}</Text>}
            {recipe.notes && <Text className="recipe-card__summary">{recipe.notes}</Text>}
          </View>
          <View className="recipe-card__metrics">
            {ratio && <Text className="recipe-card__ratio">{ratio}</Text>}
            <Text className="recipe-card__summary">
              {[recipe.params.waterGrams && `${recipe.params.waterGrams} g`,
                recipe.params.temperature && `${recipe.params.temperature} ℃`, duration ? clockText(duration) : null]
                .filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Button>
        <View className="recipe-card__controls">
          {!builtin && <Button disabled={!!favoriting} aria-pressed={!!recipe.favorite} onClick={() => void favorite(recipe)}>
            {recipe.favorite ? '已收藏' : '收藏'}
          </Button>}
          {!builtin && <Button onClick={() => Taro.navigateTo({ url: `${editUrl}&id=${encodeURIComponent(recipe.id)}` })}>编辑</Button>}
          <Button onClick={() => Taro.navigateTo({ url: `${editUrl}&copy=${encodeURIComponent(recipe.id)}` })}>复制</Button>
        </View>
      </View>
    )
  }

  return (
    <View className={`page recipe-page ${themeClass}`}>
      <BackBar fallback={fromBrew ? '/pages/brew/method/index' : '/pages/settings/index'} />
      <View className="page__header">
        <Text className="page__title">{fromBrew ? '选择方案' : '冲煮方案'}</Text>
        <Text className="recipe-en">Brew Plans</Text>
      </View>
      <View className="page__body">
        <View className="recipe-heading">
          <View>
            {fromBrew ? <Text className="section-title">{METHOD_MAP[methodId].name}</Text> :
              <Picker mode="selector" range={BREW_METHODS.map(method => method.name)}
                value={BREW_METHODS.findIndex(method => method.id === methodId)}
                onChange={event => {
                  const method = BREW_METHODS[Number(event.detail.value)]
                  if (method) setMethodId(method.id)
                }}>
                <View className="recipe-method-select"><Text>{METHOD_MAP[methodId].name}</Text><Text>⌄</Text></View>
              </Picker>}
            {bean && <Text className="recipe-card__summary">{bean.name}</Text>}
          </View>
          <Button className="recipe-new" onClick={() => Taro.navigateTo({ url: editUrl })}>＋ 新建方案</Button>
        </View>
        <View className="block">
          <Text className="section-title">推荐方案</Text>
          {builtins.map(recipe => renderRecipe(recipe, true))}
        </View>
        <View className="block">
          <Text className="section-title">我的方案</Text>
          {personal.map(recipe => renderRecipe(recipe))}
          {!personal.length && !recipes.isError && !recipes.isPending && <View className="empty empty--inline">可新建方案，也可复制一个推荐方案</View>}
          {recipes.isError && <Button className="recipe-new" onClick={() => void recipes.refetch()}>方案加载失败，重试</Button>}
        </View>
        {fromBrew && <ActionBar className="actions recipe-actions">
          <Button className="btn btn--ghost" onClick={manual}>手动设置</Button>
          <Button className="btn btn--primary" disabled={!choice?.steps.length || !beanId} onClick={usePlan}>使用此方案</Button>
        </ActionBar>}
      </View>
    </View>
  )
}
