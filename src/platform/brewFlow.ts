import Taro from '@tarojs/taro'
import { METHOD_MAP, POUR_OVER, isPourOverMethod } from '../domain/methods'
import type { Equipment } from '../domain/types'
import { api } from '../services'
import { useBrewDraft } from '../store/useBrewDraft'

export function matchesBrewEquipment(type: Equipment['type'], method: string) {
  if (type === 'grinder' || type === 'scale') return true
  if (method === POUR_OVER || isPourOverMethod(method)) return type === 'dripper' || type === 'brewer'
  return type === (method === 'espresso' ? 'espresso' : 'brewer')
}

export async function openBrewSetup(method?: string) {
  if (!method || (method !== POUR_OVER && !METHOD_MAP[method])) {
    await Taro.navigateTo({ url: '/pages/brew/method/index' })
    return
  }

  if (method === POUR_OVER || isPourOverMethod(method)) {
    await Taro.navigateTo({ url: `/pages/brew/equipment/index?method=${method}` })
    return
  }

  const equipment = await api.listEquipment().catch(() => undefined)
  if (!equipment || equipment.items.some(item => matchesBrewEquipment(item.type, method))) {
    await Taro.navigateTo({ url: `/pages/brew/equipment/index?method=${method}` })
    return
  }

  useBrewDraft.getState().setMethod(method)
  useBrewDraft.getState().setEquipmentIds([])
  await Taro.navigateTo({ url: '/pages/brew/recipe/index?from=brew' })
}
