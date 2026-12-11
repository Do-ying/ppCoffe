import { useEffect, useRef, useState } from 'react'
import { Button, Input, Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQueryClient } from '@tanstack/react-query'
import ActionBar from '../../../components/action-bar'
import BackBar from '../../../components/back-bar'
import { useFlavorCatalog } from '../../../store/useFlavorCatalog'
import { useResolvedTheme } from '../../../store/useTheme'
import { registerPageBackGuard } from '../../../platform/navigation'
import { api } from '../../../services'
import { flavorCategoryLabel, flavorSubcategoryLabel, flavorEnglish, flavorNote, validateFlavorCategories, type FlavorCategory, type FlavorSubcategory } from '../../../domain/flavor'
import { FLAVOR_PALETTE, isFlavorColor, recommendFlavorColor, resolveFlavorColor, tintFlavorColor } from '../../../domain/flavorColor'
import './index.scss'

type Note = FlavorSubcategory['descriptors'][number]
type Node = FlavorCategory | FlavorSubcategory | Note
type Edit = { kind: 'category' | 'group' | 'note'; id?: string; label: string; labelEn: string; description: string; color: string; colorMode: 'fixed' | 'inherit' | 'recommend'; key: string }
const route = '/pages/settings/flavors/index'
const palette = [...Object.values(FLAVOR_PALETTE.category), '#DE822D', '#5968AD', '#B4475C', '#D5C28A', '#A58158']

export default function FlavorCatalogPage() {
  const { theme, themeClass } = useResolvedTheme()
  const catalog = useFlavorCatalog()
  const cache = useQueryClient()
  const initial = useRef('')
  const [draft, setDraft] = useState<FlavorCategory[]>()
  const [categoryId, setCategoryId] = useState('')
  const [groupId, setGroupId] = useState('')
  const [editing, setEditing] = useState<Edit>()
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  useEffect(() => {
    if (!catalog.data || draft !== undefined) return
    initial.current = JSON.stringify(catalog.data.categories)
    setDraft(JSON.parse(initial.current))
  }, [catalog.data, draft])
  const category = draft?.find(item => item.id === categoryId)
  const group = category?.subcategories.find(item => item.id === groupId)
  const kind: Edit['kind'] = group ? 'note' : category ? 'group' : 'category'
  const kindLabel = kind === 'note' ? '具体风味' : kind === 'group' ? '子类' : '大类'
  const items: Node[] = group?.descriptors ?? category?.subcategories ?? draft ?? []
  const dirty = draft !== undefined && JSON.stringify(draft) !== initial.current
  const labelOf = (item: Node) => 'subcategories' in item ? flavorCategoryLabel(item) : 'descriptors' in item ? flavorSubcategoryLabel(item) : item.label

  const parentColor = kind === 'note' && group ? resolveFlavorColor(group, category?.color) : category?.color
  const editingColor = editing?.colorMode === 'recommend' ? recommendFlavorColor({ id: editing.key, label: editing.label, labelEn: editing.labelEn }, parentColor)
    : editing?.colorMode === 'inherit' ? parentColor ?? '#8B8390' : editing?.color ?? '#8B8390'
  const begin = (item?: Node) => setEditing({ kind, id: item?.id, key: item?.id ?? `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    label: item ? labelOf(item) : '', labelEn: item ? flavorEnglish(item) : '', description: item ? flavorNote(item).description : '',
    color: item ? resolveFlavorColor(item, parentColor) : parentColor ?? '#8B8390',
    colorMode: item ? item.colorMode === 'inherit' ? 'inherit' : 'fixed' : 'recommend' })


  const finishEdit = () => {
    if (!editing || !draft) return
    if (!editing.label.trim()) { void Taro.showToast({ title: '请填写中文名称', icon: 'none' }); return }
    if (!isFlavorColor(editingColor)) {
      void Taro.showToast({ title: '颜色格式为 # 加六位十六进制数', icon: 'none' }); return
    }
    const node = { id: editing.key,
      label: editing.label.trim(), labelEn: editing.labelEn.trim(), description: editing.description.trim(),
      color: editing.colorMode === 'inherit' ? undefined : editingColor, colorMode: editing.colorMode === 'inherit' ? 'inherit' as const : 'fixed' as const }
    const replace = <T extends Node>(list: T[], value: T): T[] => editing.id
      ? list.map(item => item.id === editing.id ? { ...item, ...value } : item) : [...list, value]
    if (editing.kind === 'category') {
      const previous = draft.find(item => item.id === editing.id)
      setDraft(replace(draft, { ...node, color: editingColor, colorMode: 'fixed', subcategories: previous?.subcategories ?? [] }))
    } else if (editing.kind === 'group') {
      setDraft(draft.map(cat => cat.id !== categoryId ? cat : { ...cat, subcategories: replace(cat.subcategories,
        { ...node, descriptors: cat.subcategories.find(item => item.id === editing.id)?.descriptors ?? [] }) }))
    } else {
      setDraft(draft.map(cat => cat.id !== categoryId ? cat : { ...cat, subcategories: cat.subcategories.map(sub => sub.id !== groupId ? sub : { ...sub, descriptors: replace(sub.descriptors, node) }) }))
    }
    setEditing(undefined)
  }

  const remove = async (item: Node) => {
    const answer = await Taro.showModal({ title: `删除「${labelOf(item)}」？`,
      content: '将从可选词库中移除此项及其下级风味。已保存的豆子和品鉴记录会保留原有标签。', confirmText: '删除', confirmColor: '#b33e46' })
    if (!answer.confirm) return
    setDraft(current => kind === 'category' ? current?.filter(cat => cat.id !== item.id)
      : current?.map(cat => cat.id !== categoryId ? cat : { ...cat, subcategories: kind === 'group'
        ? cat.subcategories.filter(sub => sub.id !== item.id)
        : cat.subcategories.map(sub => sub.id !== groupId ? sub : { ...sub, descriptors: sub.descriptors.filter(note => note.id !== item.id) }) }))
  }

  const save = async () => {
    if (busy.current || !draft) return false
    try {
      validateFlavorCategories(draft)
      busy.current = true; setSaving(true)
      const updated = await api.updateFlavorWheel(draft)
      initial.current = JSON.stringify(updated.categories)
      setDraft(updated.categories)
      cache.setQueryData(['flavor-wheel'], updated)
      void Taro.showToast({ title: '风味库已保存', icon: 'success' })
      return true
    } catch (error) {
      void Taro.showToast({ title: error instanceof Error ? error.message : '保存失败，请重试', icon: 'none' })
      return false
    } finally { busy.current = false; setSaving(false) }
  }
  useEffect(() => registerPageBackGuard(route, async () => {
    if (busy.current) return false
    if (editing) { void Taro.showToast({ title: '请先完成或取消当前编辑', icon: 'none' }); return false }
    if (!dirty) return true
    try {
      const result = await Taro.showActionSheet({ itemList: ['保存并返回', '放弃更改'] })
      if (result.tapIndex === 0) return save()
      setDraft(JSON.parse(initial.current)); return true
    } catch { return false }
  }), [dirty, editing, draft])

  return <View className={`page flavor-manager ${themeClass}`}>
    <BackBar fallback="/pages/settings/index" />
    <View className="page__header"><Text className="page__title">{editing ? `${editing.id ? '编辑' : '添加'}${editing.kind === 'category' ? '大类' : editing.kind === 'group' ? '子类' : '具体风味'}` : '风味资料库'}</Text>
      <Text className="dim flavor-manager__intro">{editing ? '完成编辑后，保存风味库即可全局生效' : '统一管理轮盘分类、风味名称和描述，修改后保存生效'}</Text></View>
    <View className="page__body">
      {catalog.isError && draft === undefined && <Button className="btn" onClick={() => void catalog.refetch()}>加载失败，点击重试</Button>}
      {draft === undefined && !catalog.isError && <Text className="dim">正在加载风味资料库…</Text>}
      {draft !== undefined && (editing ? <>
        <View className="form">
          <View className="form__row"><Text className="form__label">中文名称</Text><Input className="form__input" ariaLabel="风味中文名称" maxlength={100} value={editing.label} onInput={event => setEditing({ ...editing, label: event.detail.value })} placeholder="例如 木屑" /></View>
          <View className="form__row"><Text className="form__label">英文名称</Text><Input className="form__input flavor-manager__english" ariaLabel="风味英文名称" value={editing.labelEn} onInput={event => setEditing({ ...editing, labelEn: event.detail.value })} placeholder="可选" /></View>
        </View>
        <View className="block"><Text className="section-title">风味描述</Text><Textarea className="flavor-manager__description" ariaLabel="风味描述" value={editing.description} maxlength={1000} onInput={event => setEditing({ ...editing, description: event.detail.value })} placeholder="描述闻起来或喝起来的感受" /></View>
        <View className="block">
          <Text className="section-title">风味颜色</Text>
          <View className="flavor-manager__color-preview" style={{ backgroundColor: tintFlavorColor(isFlavorColor(editingColor) ? editingColor : '#8B8390', .18, theme === 'dark' ? '#202124' : '#FFFFFF') }}>
            <View className="flavor-manager__preview-dot" style={{ backgroundColor: editingColor }} />
            <View><Text>{editing.label || '风味颜色预览'}</Text><Text className="flavor-manager__hint">{editing.colorMode === 'recommend' ? '按名称推荐，完成编辑后固定保存' : editing.colorMode === 'inherit' ? '随父类颜色同步更新' : '颜色已固定，修改名称不会重置'}</Text></View>
          </View>
          <View className="flavor-manager__color-actions">
            <Button ariaLabel="自动推荐颜色" onClick={() => setEditing({ ...editing, colorMode: 'recommend' })}>自动推荐</Button>
            {editing.kind !== 'category' && <Button ariaLabel="跟随父类颜色" onClick={() => setEditing({ ...editing, colorMode: 'inherit' })}>跟随父类</Button>}
          </View>
          <View className="flavor-manager__palette">{palette.map(color => <Button key={color} className={`flavor-manager__swatch${editingColor.toLowerCase() === color.toLowerCase() ? ' flavor-manager__swatch--selected' : ''}`}
            ariaLabel={`选择颜色${color}`} aria-pressed={editingColor.toLowerCase() === color.toLowerCase()} style={{ backgroundColor: color }} onClick={() => setEditing({ ...editing, color, colorMode: 'fixed' })} />)}</View>
          <View className="form"><View className="form__row"><Text className="form__label">自定颜色</Text><Input className="form__input" ariaLabel="分类颜色" maxlength={7} value={editingColor} onInput={event => setEditing({ ...editing, color: event.detail.value, colorMode: 'fixed' })} /></View></View>
        </View>
        <ActionBar><Button className="btn btn--ghost" style={{ color: 'var(--text)', backgroundColor: 'var(--surface)' }} onClick={() => setEditing(undefined)}>取消编辑</Button><Button className="btn btn--primary" onClick={finishEdit}>完成编辑</Button></ActionBar>
      </> : <>
        <View className="flavor-manager__path">
          <Button className="flavor-manager__crumb" onClick={() => { setCategoryId(''); setGroupId('') }}>全部大类</Button>
          {category && <><Text>·</Text><Button className="flavor-manager__crumb" onClick={() => setGroupId('')}>{flavorCategoryLabel(category)}</Button></>}
          {group && <><Text>·</Text><Text>{flavorSubcategoryLabel(group)}</Text></>}
        </View>
        <View className="flavor-manager__head"><Text className="section-title">{category ? group ? '具体风味' : '二级分类' : '风味大类'} · {items.length}</Text><Button className="flavor-manager__add" onClick={() => begin()}>添加{kindLabel}</Button></View>
        <View className="flavor-manager__list">{items.map(item => {
          const children = 'subcategories' in item ? item.subcategories : 'descriptors' in item ? item.descriptors : undefined
          return <View className="flavor-manager__row" key={item.id}>
            <Button className="flavor-manager__open" onClick={() => {
              if (kind === 'category') { setCategoryId(item.id); setGroupId('') }
              else if (kind === 'group') setGroupId(item.id)
              else begin(item)
            }}>
              <View className="flavor-manager__dot" style={{ backgroundColor: resolveFlavorColor(item, parentColor) }} />
              <View className="flavor-manager__copy"><Text className="flavor-manager__name">{labelOf(item)}</Text>
                {!!flavorEnglish(item) && <Text className="flavor-manager__english">{flavorEnglish(item)}</Text>}
                <Text className="flavor-manager__hint">{children ? children.length ? `${children.length} 个${kind === 'category' ? '子类' : '细分风味'}` : '无细分 · 可直接选择' : flavorNote(item).description}</Text>
              </View>
            </Button>
            <View className="flavor-manager__row-actions"><Button ariaLabel={`编辑${labelOf(item)}`} onClick={() => begin(item)}>编辑</Button><Button ariaLabel={`删除${labelOf(item)}`} className="danger" onClick={() => void remove(item)}>删除</Button></View>
          </View>
        })}</View>
        {!items.length && <View className="empty empty--inline">{category ? '没有下级风味，轮盘会停留在当前层。需要细分时可继续添加。' : '请添加至少一个大类后保存。'}</View>}
        <Text className="dim flavor-manager__footnote">没有下级的分类可以直接添加为风味，轮盘不会生成空的外环。</Text>
        <ActionBar><Button className="btn btn--primary" style={{ color: 'var(--on-signal)' }} disabled={saving || !dirty} onClick={() => void save()}>{saving ? '保存中…' : '保存风味库'}</Button></ActionBar>
      </>)}
    </View>
  </View>
}
