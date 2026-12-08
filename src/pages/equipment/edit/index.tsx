import { useEffect, useState } from 'react'
import { View, Text, Input, Textarea, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, isBrowserMode, isLocalMode } from '../../../services'
import type { Equipment } from '../../../domain/types'
import { pickImages, type PickedImage } from '../../../platform/image'
import { uploadCoverImage } from '../../../services/uploads'
import { useResolvedTheme } from '../../../store/useTheme'
import { useBrewDraft } from '../../../store/useBrewDraft'
import BackBar from '../../../components/back-bar'

import './index.scss'

const TYPES: Equipment['type'][] = [
  'grinder',
  'dripper',
  'brewer',
  'espresso',
  'scale',
  'roaster',
  'other'
]

const TYPE_LABELS: Record<Equipment['type'], string> = {
  grinder: '磨豆机',
  dripper: '滤杯',
  brewer: '冲煮器具',
  espresso: '咖啡机',
  scale: '电子秤',
  roaster: '烘豆机',
  other: '其他'
}

export default function EquipmentEditPage() {
  const { themeClass } = useResolvedTheme()
  const router = Taro.useRouter()
  const id = router.params.id
  const fromBrew = router.params.from === 'brew'
  const queryClient = useQueryClient()

  const { data: list } = useQuery({ queryKey: ['equipment'], queryFn: api.listEquipment })
  const existing = id ? list?.items.find(item => item.id === id) : undefined

  const [type, setType] = useState<Equipment['type']>('grinder')
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [notes, setNotes] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [choosingImage, setChoosingImage] = useState(false)
  const [pickedImage, setPickedImage] = useState<PickedImage>()
  const [removeImage, setRemoveImage] = useState(false)
  const imagePreview = pickedImage?.path ?? (removeImage ? undefined : existing?.imageUrl)

  // 编辑态：回填已有器具
  useEffect(() => {
    if (!id || loaded || !list) return
    const found = list.items.find(e => e.id === id)
    if (found) {
      setType(found.type)
      setName(found.name || '')
      setBrand(found.brand || '')
      setModel(found.model || '')
      setNotes(found.notes || '')
    }
    setLoaded(true)
  }, [id, list, loaded])

  const chooseImage = async () => {
    if (saving || choosingImage) return
    setChoosingImage(true)
    try {
      const [image] = await pickImages(1)
      if (image) setPickedImage(image)
    } catch (error) {
      void Taro.showToast({ title: error instanceof Error ? error.message : '无法读取图片', icon: 'none' })
    } finally {
      setChoosingImage(false)
    }
  }

  const save = async () => {
    if (saving || choosingImage || (id && !loaded)) return
    if (!name.trim()) {
      Taro.showToast({ title: '请填写名称', icon: 'none' })
      return
    }
    const payload: Partial<Equipment> = {
      type,
      name: name.trim(),
      brand: brand.trim() || undefined,
      model: model.trim() || undefined,
      notes: notes.trim() || undefined
    }
    setSaving(true)
    let newImageKey: string | undefined
    try {
      if (pickedImage) {
        const uploaded = await uploadCoverImage('equipment', pickedImage.path, pickedImage.size)
        newImageKey = uploaded.objectKey
        payload.imageKey = uploaded.objectKey
        payload.imageUrl = uploaded.url
      } else if (removeImage) {
        payload.imageKey = null
        payload.imageUrl = null
      }
      const saved = await (id ? api.updateEquipment(id, payload) : api.createEquipment(payload))
      newImageKey = undefined
      if (existing?.imageKey && (pickedImage || removeImage)) {
        void api.deleteUpload(existing.imageKey).catch(() => {})
      }
      await queryClient.cancelQueries({ queryKey: ['equipment'] })
      queryClient.setQueryData<{ items: Equipment[] }>(['equipment'], current => current && ({
        items: current.items.some(item => item.id === saved.id)
          ? current.items.map(item => item.id === saved.id ? saved : item)
          : [...current.items, saved]
      }))
      if (!id && fromBrew) useBrewDraft.getState().toggleEquipment(saved.id)
      void queryClient.invalidateQueries({ queryKey: ['equipment'] })
      Taro.showToast({ title: '已保存', icon: 'success' })
      await Taro.navigateBack().catch(() => Taro.switchTab({ url: '/pages/equipment/list/index' }))
    } catch (error) {
      if (newImageKey) void api.deleteUpload(newImageKey).catch(() => {})
      Taro.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!id || saving || choosingImage) return
    const res = await Taro.showModal({
      title: '删除器具',
      content: '删除后不影响已记录的历史冲煮',
      confirmColor: '#C0392B'
    })
    if (!res.confirm) return
    await api.deleteEquipment(id)
    if (existing?.imageKey) void api.deleteUpload(existing.imageKey).catch(() => {})
    void queryClient.invalidateQueries({ queryKey: ['equipment'] })
    Taro.showToast({ title: '已删除', icon: 'success' })
    setTimeout(() => Taro.navigateBack(), 600)
  }

  return (
    <View className={`page ${themeClass}`}>
      <BackBar fallback="/pages/equipment/list/index" />
      <View className="page__header">
        <Text className="eyebrow">{id ? 'EDIT EQUIPMENT' : 'NEW EQUIPMENT'}</Text>
        <Text className="page__title">{id ? '编辑器具' : '新增器具'}</Text>
      </View>

      <View className="page__body">
        <View className="block">
          <Text className="section-title">类型</Text>
          <View className="chips">
            {TYPES.map(t => (
              <View
                key={t}
                className={type === t ? 'tag tag--active' : 'tag'}
                onClick={() => setType(t)}
              >
                {TYPE_LABELS[t]}
              </View>
            ))}
          </View>
        </View>

        <View className="block">
          <Text className="section-title">信息</Text>
          <View className="form">
            <View className="form__row">
              <Text className="form__label">名称</Text>
              <Input
                className="form__input"
                value={name}
                placeholder={type === 'grinder' ? '如 EK43' : '器具名称'}
                onInput={e => setName(e.detail.value)}
              />
            </View>
            <View className="form__row">
              <Text className="form__label">品牌</Text>
              <Input
                className="form__input"
                value={brand}
                placeholder="可选"
                onInput={e => setBrand(e.detail.value)}
              />
            </View>
            <View className="form__row">
              <Text className="form__label">型号</Text>
              <Input
                className="form__input"
                value={model}
                placeholder="可选"
                onInput={e => setModel(e.detail.value)}
              />
            </View>
            <View className="form__row form__row--block">
              <Text className="form__label">
                {type === 'grinder' ? '刻度基准' : '备注'}
              </Text>
              <Textarea
                className="form__textarea"
                value={notes}
                placeholder={
                  type === 'grinder' ? '如 #22 约 0.8mm，粗细以刻度计' : '可选'
                }
                onInput={e => setNotes(e.detail.value)}
              />
            </View>
          </View>
        </View>

        {(isLocalMode || isBrowserMode) && (
          <View className="block">
            <Text className="section-title">器具图片</Text>
            <View className="equipment-cover btn btn--ghost" onClick={chooseImage}>
              {imagePreview ? <Image className="equipment-cover__image" src={imagePreview} mode="aspectFit" /> : (
                <Text>{choosingImage ? '正在选图…' : '选择图片（可选）'}</Text>
              )}
            </View>
            {imagePreview && (
              <View className="equipment-cover__actions">
                <View className="btn btn--ghost" onClick={chooseImage}>更换图片</View>
                <View className="btn btn--ghost" onClick={saving || choosingImage ? undefined : () => {
                  setPickedImage(undefined)
                  setRemoveImage(true)
                }}>移除图片</View>
              </View>
            )}
          </View>
        )}

        <View className="actions">
          <View className="btn btn--primary" onClick={saving || choosingImage ? undefined : save}>
            {saving ? '保存中…' : '保存'}
          </View>
          {id && (
            <View className="btn btn--ghost btn--danger" onClick={remove}>
              删除器具
            </View>
          )}
        </View>
      </View>
    </View>
  )
}
