import Taro from '@tarojs/taro'

export const TAB_PAGES = ['/pages/home/index', '/pages/equipment/list/index', '/pages/brew/list/index']

export function pageRoute(page?: { route?: string; path?: string }): string {
  const path = (page?.route || page?.path || '').split('?')[0]
  return path ? '/' + path.replace(/^\/+/, '') : ''
}

let savedBrewToOpen: string | undefined

export async function showSavedBrew(id: string) {
  savedBrewToOpen = id
  try {
    await Taro.switchTab({ url: '/pages/home/index' })
  } catch {
    savedBrewToOpen = undefined
    void Taro.showToast({ title: '记录已保存，详情打开失败', icon: 'none' })
  }
}

// 等首页显示后再打开详情，让返回栈只保留首页和刚保存的记录。
export async function openSavedBrewFromHome() {
  const id = savedBrewToOpen
  if (!id) return
  savedBrewToOpen = undefined
  try {
    await Taro.navigateTo({ url: `/pages/brew/detail/index?id=${encodeURIComponent(id)}&from=save` })
    void Taro.showToast({ title: '冲煮记录已保存', icon: 'success' })
  } catch {
    void Taro.showToast({ title: '记录已保存，详情打开失败', icon: 'none' })
  }
}

const pageBackGuards = new Map<string, () => Promise<boolean>>()

export function registerPageBackGuard(route: string, guard: () => Promise<boolean>) {
  pageBackGuards.set(route, guard)
  return () => { if (pageBackGuards.get(route) === guard) pageBackGuards.delete(route) }
}

export async function confirmPageBack(route: string) {
  return pageBackGuards.get(route)?.() ?? true
}
