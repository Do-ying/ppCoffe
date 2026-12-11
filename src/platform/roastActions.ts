import Taro from '@tarojs/taro'
import type { QueryClient } from '@tanstack/react-query'
import type { RoastBatch } from '../domain/types'
import { api } from '../services'

/** 列表与炉次详情使用同一套删除确认，默认不改动记录。 */
export async function confirmRoastDeletion(roast: RoastBatch, cache: QueryClient) {
  try {
    const [brews, events] = await Promise.all([api.beanBrews(roast.beanId), api.listRestEvents(roast.beanId)])
    const brewCount = brews.items.filter(item => item.roastBatchId === roast.id).length
    const eventCount = events.items.filter(item => item.roastBatchId === roast.id).length
    const linked = [brewCount ? `${brewCount} 条冲煮记录（含品鉴和附图）` : '', eventCount ? `${eventCount} 条养豆记录` : ''].filter(Boolean)
    const { confirm } = await Taro.showModal({
      title: '删除烘焙记录',
      content: `将删除「${roast.batchNo}」${linked.length ? `，同时删除关联的 ${linked.join('、')}` : ''}。${roast.completed ? `生豆库存恢复 ${roast.greenGrams} 克。` : ''}该炉赏味期设置一并删除，操作无法恢复。`,
      confirmText: linked.length ? '一并删除' : '删除记录', confirmColor: '#C0392B'
    })
    if (!confirm) return false
    await api.deleteRoast(roast.id, true)
    cache.removeQueries({ queryKey: ['roast', roast.id], exact: true })
    await Promise.all([
      ['beans'], ['bean', roast.beanId], ['roasts'], ['beanRoasts', roast.beanId],
      ['brews'], ['beanBrews', roast.beanId], ['restEvents', roast.beanId], ['summary']
    ].map(queryKey => cache.invalidateQueries({ queryKey })))
    void Taro.showToast({ title: '烘焙记录已删除', icon: 'success' })
    return true
  } catch (error) {
    void Taro.showToast({ title: error instanceof Error ? error.message : '删除失败，请重试', icon: 'none' })
    return false
  }
}
