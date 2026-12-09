import Taro from '@tarojs/taro'
import { create } from 'zustand'

const STORAGE_KEY = process.env.TARO_APP_API_MODE === 'browser' ? 'ppcoffe.browser.roasting' : 'ppcoffe.roasting'

function loadRoasting(): boolean {
  try {
    return Taro.getStorageSync(STORAGE_KEY) !== false
  } catch {
    return true
  }
}

export const useRoasting = create<{
  enabled: boolean
  setEnabled: (enabled: boolean) => void
}>(set => ({
  enabled: loadRoasting(),
  setEnabled: enabled => {
    set({ enabled })
    try {
      Taro.setStorageSync(STORAGE_KEY, enabled)
    } catch {
      void Taro.showToast({ title: '设置仅在本次使用中生效', icon: 'none' })
    }
  }
}))
