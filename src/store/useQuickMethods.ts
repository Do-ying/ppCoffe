import Taro from '@tarojs/taro'
import { create } from 'zustand'
import { BREW_METHODS } from '../domain/methods'

const STORAGE_KEY = 'ppcoffe.quickMethods'
const DEFAULT_METHOD_IDS = BREW_METHODS.slice(0, 8).map(method => method.id)

function loadMethodIds(): string[] {
  try {
    const saved: unknown = Taro.getStorageSync(STORAGE_KEY)
    if (Array.isArray(saved)) {
      return BREW_METHODS.map(method => method.id).filter(id => saved.includes(id))
    }
  } catch {
    // 存储不可用时沿用首页默认方式。
  }
  return DEFAULT_METHOD_IDS
}

interface QuickMethodsState {
  methodIds: string[]
  setMethodIds: (methodIds: string[]) => void
}

export const useQuickMethods = create<QuickMethodsState>(set => ({
  methodIds: loadMethodIds(),
  setMethodIds: methodIds => {
    set({ methodIds })
    try {
      Taro.setStorageSync(STORAGE_KEY, methodIds)
    } catch {
      Taro.showToast({ title: '设置仅在本次使用中生效', icon: 'none' })
    }
  }
}))
