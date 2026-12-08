import Taro from '@tarojs/taro'
import { create } from 'zustand'
import { DEFAULT_PEAK_WINDOW, type PeakWindow } from '../domain/rest'

const STORAGE_KEY = process.env.TARO_APP_API_MODE === 'browser' ? 'ppcoffe.browser.peakWindows' : 'ppcoffe.peakWindows'

interface PeakSettings {
  defaultWindow: PeakWindow
  beanWindows: Record<string, PeakWindow>
}

interface PeakState extends PeakSettings {
  saveWindow: (window: PeakWindow | undefined, beanId?: string) => void
}

function loadSettings(): PeakSettings {
  try {
    const saved = Taro.getStorageSync(STORAGE_KEY) as Partial<PeakSettings> | undefined
    return { defaultWindow: saved?.defaultWindow ?? DEFAULT_PEAK_WINDOW, beanWindows: saved?.beanWindows ?? {} }
  } catch {
    return { defaultWindow: DEFAULT_PEAK_WINDOW, beanWindows: {} }
  }
}

export const usePeakWindows = create<PeakState>((set, get) => ({
  ...loadSettings(),
  saveWindow: (window, beanId) => {
    const { defaultWindow, beanWindows } = get()
    const next = {
      defaultWindow: beanId ? defaultWindow : window ?? DEFAULT_PEAK_WINDOW,
      beanWindows: { ...beanWindows }
    }
    if (beanId) {
      if (window) next.beanWindows[beanId] = window
      else delete next.beanWindows[beanId]
    }
    Taro.setStorageSync(STORAGE_KEY, next)
    set(next)
  }
}))
