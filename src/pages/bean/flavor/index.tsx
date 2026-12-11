import ActionBar from '../../../components/action-bar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, ScrollView, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import BackBar from '../../../components/back-bar'
import FlavorPicker, { type FlavorSelection } from '../../../components/flavor-picker'
import FlavorTags from '../../../components/flavor-tags'
import { registerPageBackGuard, pageRoute } from '../../../platform/navigation'
import { useFlavorCatalog } from '../../../store/useFlavorCatalog'
import { conflictingFlavor } from '../../../domain/flavor'
import { api } from '../../../services'
import { useResolvedTheme } from '../../../store/useTheme'
import { useBrewDraft } from '../../../store/useBrewDraft'
import './index.scss'

const route = '/pages/bean/flavor/index'
const selectionKey = (items: FlavorSelection[]) => items.map(item => item.id).sort().join('|')

export default function BeanFlavorPage() {
  const { themeClass } = useResolvedTheme()
  const params = Taro.useRouter().params
  const beanId = params.id as string
  const isBrew = params.source === 'brew'
  const isEdit = params.source === 'bean-edit'
  const channel = useMemo(() => isEdit ? Taro.getCurrentInstance().page?.getOpenerEventChannel?.() : undefined, [isEdit])
  const cache = useQueryClient()
  const { categories } = useFlavorCatalog()
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const initial = useRef<FlavorSelection[]>(isBrew ? [...useBrewDraft.getState().draft.descriptors] : [])
  const [pending, setPending] = useState<FlavorSelection[] | undefined>(isBrew ? initial.current : undefined)
  const bean = useQuery({ queryKey: ['bean', beanId], queryFn: () => api.getBean(beanId), enabled: !isBrew && !isEdit && !!beanId })
  const dirty = pending !== undefined && selectionKey(pending) !== selectionKey(initial.current)
  const fallback = isEdit ? `/pages/bean/edit/index${beanId ? `?id=${encodeURIComponent(beanId)}` : ''}` : isBrew ? '/pages/brew/flavor/index' : beanId ? `/pages/bean/detail/index?id=${encodeURIComponent(beanId)}` : '/pages/home/index'

  useEffect(() => {
    if (!isBrew && !isEdit && bean.data && pending === undefined) {
      initial.current = [...(bean.data.flavorGuidance ?? [])]
      setPending(initial.current)
    }
  }, [bean.data, pending, isBrew, isEdit])

  useEffect(() => {
    if (!isEdit || !channel) return
    const load = (items: FlavorSelection[]) => {
      initial.current = [...items]
      setPending([...items])
    }
    channel.on('initialFlavors', load)
    return () => channel.off('initialFlavors', load)
  }, [channel, isEdit])

  const toggleFlavor = (item: FlavorSelection) => {
    if (busy.current) return
    if (!pending?.some(entry => entry.id === item.id)) {
      const conflict = conflictingFlavor(item, pending ?? [], categories)
      if (conflict) { void Taro.showToast({ title: `请先移除「${conflict.label}」`, icon: 'none' }); return }
    }
    setPending(current => current?.some(entry => entry.id === item.id)
      ? current.filter(entry => entry.id !== item.id)
      : [...(current ?? []), item])
  }

  const save = async () => {
    if (busy.current || !pending) return false
    busy.current = true
    setSaving(true)
    try {
      if (isEdit) {
        if (!channel) throw new Error('请从豆子编辑页打开风味选择')
        channel.emit('flavorsConfirmed', pending)
      } else if (isBrew) {
        useBrewDraft.getState().setDescriptors(pending)
      } else {
        if (!bean.data) return false
        const saved = await api.updateBean(bean.data.id, { flavorGuidance: pending })
        cache.setQueryData(['bean', beanId], saved)
        void cache.invalidateQueries({ queryKey: ['beans'] })
      }
      initial.current = [...pending]
      return true
    } catch {
      void Taro.showToast({ title: '风味保存失败，请重试', icon: 'none' })
      return false
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  useEffect(() => registerPageBackGuard(route, async () => {
    if (busy.current) return false
    if (!dirty) return true
    try {
      const answer = await Taro.showActionSheet({ itemList: ['保存并返回', '放弃更改'] })
      if (answer.tapIndex === 0) return save()
      setPending([...initial.current])
      return true
    } catch {
      return false
    }
  }), [dirty, pending, bean.data])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const warn = (event: BeforeUnloadEvent) => {
      const pages = Taro.getCurrentPages()
      if (dirty && pageRoute(pages[pages.length - 1]) === route) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const finish = async () => {
    if (!(await save())) return
    if (Taro.getCurrentPages().length > 1) void Taro.navigateBack()
    else if (!isBrew && !isEdit && !beanId) void Taro.switchTab({ url: fallback })
    else void Taro.redirectTo({ url: fallback })
  }

  return (
    <View className={`page bean-flavor-page ${themeClass}`}>
      <BackBar fallback={fallback} />
      <View className="page__header">
        <Text className="page__title">{isBrew ? '本次品鉴风味' : '风味指导'}</Text>
        <Text className="dim bean-flavor-page__subtitle">{isEdit ? '确认风味后返回表单，保存豆子时一起保存' : isBrew ? '记录这一杯实际感受到的风味' : bean.data?.name ?? '正在加载豆子…'}</Text>
      </View>
      <View className="page__body bean-flavor-page__body">
        {bean.isError && !isBrew && !isEdit && <Button className="btn" onClick={() => void bean.refetch()}>豆子加载失败，点击重试</Button>}
        {pending !== undefined && <>
          <FlavorPicker selected={pending} onToggle={toggleFlavor} />
          <ActionBar className="bean-flavor-page__footer">
            <View className="bean-flavor-page__selection-head">
              <Text className="section-title">已选风味{pending.length ? ` · ${pending.length}` : ''}</Text>
              {!!pending.length && <Button className="bean-flavor-page__clear" style={{ color: 'var(--text-dim)' }} disabled={saving} onClick={() => setPending([])}>清空</Button>}
            </View>
            <ScrollView scrollY className="bean-flavor-page__selected">
              <FlavorTags items={pending} onRemove={toggleFlavor} disabled={saving} />
              {!pending.length && <Text className="dim">选择风味，可跨分类累加</Text>}
            </ScrollView>
            <Button className="btn btn--primary" style={{ color: 'var(--on-signal)' }} disabled={saving} onClick={() => void finish()}>{saving ? '保存中…' : `确认风味${pending.length ? ` · ${pending.length}` : ''}`}</Button>
          </ActionBar>
        </>}
      </View>
    </View>
  )
}
