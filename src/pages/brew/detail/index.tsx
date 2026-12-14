import ActionBar from '../../../components/action-bar'
import FlavorTags from '../../../components/flavor-tags'
import { useMemo, useRef, useState } from 'react'
import { View, Text, Image, Textarea, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../services'
import { METHOD_MAP } from '../../../domain/methods'
import { diagnose } from '../../../domain/diagnosis'
import { calendarDate } from '../../../domain/rest'
import { FLAVOR_AXIS_KEYS, type FlavorProfile } from '../../../domain/types'
import { MAX_BREW_PHOTOS, saveWithBrewPhotos, selectBrewPhotos } from '../../../services/uploads'
import { showSavedBrew } from '../../../platform/navigation'
import { useBrewDraft, draftCurve } from '../../../store/useBrewDraft'
import BrewCalendar, { brewDateLabel } from '../../../components/brew-calendar'
import { clockText } from '../../../domain/brewGuide'
import CurveChart from '../../../components/chart/CurveChart'
import FlavorRadar from '../../../components/chart/FlavorRadar'
import Markdown from '../../../components/markdown'
import { chartPalette } from '../../../styles/colors'

import './index.scss'
import { useResolvedTheme } from '../../../store/useTheme'
import BackBar from '../../../components/back-bar'

export default function BrewDetailPage() {
  const { theme, themeClass } = useResolvedTheme()
  const palette = chartPalette(theme)
  const router = Taro.useRouter()
  const id = router.params.id
  const backFallback = router.params.from === 'save' ? '/pages/home/index' : '/pages/brew/list/index'
  const draft = useBrewDraft(s => s.draft)
  const reset = useBrewDraft(s => s.reset)
  const addDraftImage = useBrewDraft(s => s.addImage)
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  const savingBrew = useRef(false)
  const [addingImages, setAddingImages] = useState(false)
  const [brewDay, setBrewDay] = useState(() => calendarDate(new Date()))
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [editingNotes, setEditingNotes] = useState<{ note: string; review: string }>()

  const { data: record, isError } = useQuery({
    queryKey: ['brew', id],
    queryFn: () => api.getBrew(id as string),
    enabled: !!id
  })

  const beanId = id ? record?.beanId : draft.beanId
  const roastBatchId = id ? record?.roastBatchId : draft.roastBatchId
  const { data: bean } = useQuery({
    queryKey: ['bean', beanId],
    queryFn: () => api.getBean(beanId as string),
    enabled: !!beanId
  })
  const { data: roast } = useQuery({
    queryKey: ['roast', roastBatchId],
    queryFn: () => api.getRoast(roastBatchId as string),
    enabled: !!roastBatchId
  })
  const { data: equipmentList } = useQuery({
    queryKey: ['equipment'],
    queryFn: api.listEquipment
  })

  // 有 id 走已保存记录，否则用当前草稿
  const methodId = record?.method ?? draft.methodId
  const method = METHOD_MAP[methodId]
  const curve = record ? record.curve : draftCurve(draft)
  const flavor: FlavorProfile = record
    ? record.flavor
    : {
        axes: draft.axes,
        descriptors: draft.descriptors,
        defects: draft.defects,
        tempStage: draft.tempStage,
        overall: Number((FLAVOR_AXIS_KEYS.reduce((sum, key) => sum + draft.axes[key], 0) /
          FLAVOR_AXIS_KEYS.length).toFixed(1)),
        note: draft.note
      }
  const params = record?.params ?? draft.params
  const guide = curve.meta?.guide
  const displayedDay = record ? calendarDate(new Date(record.brewDate)) : brewDay
  const roastDate = roast?.roastDate ? new Date(roast.roastDate.length === 10 ? roast.roastDate + 'T00:00:00' : roast.roastDate) : undefined
  const roastDay = roastDate && Number.isFinite(roastDate.getTime()) ? calendarDate(roastDate) : undefined

  const timestampForDay = (day: string, original?: Date) => {
    const date = original ? new Date(original) : day === calendarDate(new Date()) ? new Date() : new Date(day + 'T12:00:00')
    const [year, month, dateNumber] = day.split('-').map(Number)
    date.setFullYear(year, month - 1, dateNumber)
    return (day === roastDay && roastDate && roastDate > date ? roastDate : date).toISOString()
  }

  const diagnosis = useMemo(
    () => (method && flavor.axes ? diagnose(method, { ...flavor, defects: flavor.defects ?? [] }) : null),
    [method, flavor]
  )

  const equipmentNames = useMemo(() => {
    const ids = record ? record.equipmentIds ?? [] : draft.equipmentIds
    return (equipmentList?.items ?? [])
      .filter(e => ids.includes(e.id))
      .map(e => e.name)
  }, [record, draft.equipmentIds, equipmentList])

  const reviewText = record ? record.review : draft.review
  const noteText = record ? record.flavor.note ?? record.notes : draft.note
  const images = record ? record.images ?? [] : draft.images

  const addImages = async () => {
    if (addingImages || saving) return
    setAddingImages(true)
    try {
      const uploaded = await selectBrewPhotos(images.length)
      if (!uploaded.length) return
      if (record) {
        const updated = await saveWithBrewPhotos(uploaded, saved =>
          api.updateBrew(record.id, { images: [...images, ...saved] }))
        queryClient.setQueryData(['brew', record.id], updated)
        void queryClient.invalidateQueries({ queryKey: ['brews'] })
        void queryClient.invalidateQueries({ queryKey: ['beanBrews', record.beanId] })
      } else {
        uploaded.forEach(addDraftImage)
      }
    } catch (error) {
      void Taro.showToast({ title: error instanceof Error ? error.message : '照片保存失败', icon: 'none' })
    } finally {
      setAddingImages(false)
    }
  }

  const changeBrewDay = async (day: string) => {
    setCalendarOpen(false)
    if (!record) {
      setBrewDay(day)
      return
    }
    const date = new Date(record.brewDate)
    if (calendarDate(date) === day || saving || addingImages) return
    setSaving(true)
    try {
      const updated = await api.updateBrew(record.id, { brewDate: timestampForDay(day, date) })
      queryClient.setQueryData(['brew', record.id], updated)
      void queryClient.invalidateQueries({ queryKey: ['brews'] })
      void queryClient.invalidateQueries({ queryKey: ['beanBrews', record.beanId] })
      void queryClient.invalidateQueries({ queryKey: ['summary'] })
    } catch {
      void Taro.showToast({ title: '冲煮日期保存失败', icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  const save = async () => {
    if (savingBrew.current || saving || addingImages || !draft.beanId) return
    if (draft.roastBatchId && (!roastDay || brewDay < roastDay)) {
      void Taro.showToast({ title: roastDay ? '冲煮日期须在烘焙日当天或之后' : '请确认所选炉次的烘焙日期', icon: 'none' })
      return
    }
    savingBrew.current = true
    setSaving(true)
    try {
      const created = await saveWithBrewPhotos(draft.images, saved => api.createBrew({
        beanId: draft.beanId,
        roastBatchId: draft.roastBatchId,
        method: draft.methodId,
        equipmentIds: draft.equipmentIds,
        params: draft.params,
        steps: draft.steps,
        flavor,
        notes: draft.note,
        review: draft.review,
        brewDate: timestampForDay(brewDay),
        ...(curve.meta?.guide && { curve }),
        images: saved
      }))
      queryClient.setQueryData(['brew', created.id], created)
      void queryClient.invalidateQueries({ queryKey: ['brews'] })
      void queryClient.invalidateQueries({ queryKey: ['beanBrews', draft.beanId] })
      void queryClient.invalidateQueries({ queryKey: ['beans'] })
      void queryClient.invalidateQueries({ queryKey: ['bean', draft.beanId] })
      void queryClient.invalidateQueries({ queryKey: ['summary'] })
      reset()
      await showSavedBrew(created.id)
    } catch (error: unknown) {
      Taro.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
    } finally {
      savingBrew.current = false
      setSaving(false)
    }
  }
  const saveNotes = async () => {
    if (!record || !editingNotes || saving || addingImages) return
    setSaving(true)
    try {
      const updated = await api.updateBrew(record.id, {
        flavor: { ...record.flavor, note: editingNotes.note },
        notes: editingNotes.note,
        review: editingNotes.review
      })
      queryClient.setQueryData(['brew', record.id], updated)
      void queryClient.invalidateQueries({ queryKey: ['brews'] })
      void queryClient.invalidateQueries({ queryKey: ['beanBrews', record.beanId] })
      setEditingNotes(undefined)
    } catch (error: unknown) {
      Taro.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  if (id && !record) {
    return (
      <View className={`page ${themeClass}`}>
        <BackBar fallback={backFallback} />
        <View className="empty">{isError ? '读取冲煮记录失败' : '加载中…'}</View>
      </View>
    )
  }

  if (!method) {
    return (
      <View className={`page ${themeClass}`}>
        <BackBar fallback={backFallback} />
        <View className="empty">数据不完整</View>
      </View>
    )
  }

  const stats = {
    duration: curve.points.length ? curve.points[curve.points.length - 1].t : 0,
    finalWeight: curve.points.length ? curve.points[curve.points.length - 1].w : 0
  }

  return (
    <View className={`page ${themeClass}`}>
      <BackBar fallback={backFallback} />
      <View className="page__header">
        <Text className="eyebrow">{method.name.toUpperCase()}</Text>
        <Text className="page__title">{bean?.name ?? '未指定豆子'}</Text>
        {roast && <Text className="dim method-sub">烘焙炉次 · {roast.batchNo}</Text>}
        {record && bean?.kind === 'green' && !record.roastBatchId && (
          <Text className="dim method-sub">烘焙炉次 · 历史未指定</Text>
        )}
      </View>

      <View className="page__body">
        <Text className="section-title">冲煮信息</Text>
        <View className="panel brew-info">
          <View className="data-row"><Text className="data-row__label">豆子</Text><Text>{bean?.name ?? '—'}</Text></View>
          <View className="data-row"><Text className="data-row__label">冲煮方式</Text><Text>{method.name}</Text></View>
          {guide && <View className="data-row"><Text className="data-row__label">冲煮方案</Text><Text>{guide.name}</Text></View>}
          <Button
            className={`data-row brew-date-toggle${calendarOpen ? ' brew-date-toggle--open' : ''}`}
            disabled={saving || addingImages}
            aria-expanded={calendarOpen}
            onClick={() => setCalendarOpen(open => !open)}
          >
            <Text className="data-row__label">冲煮日期</Text>
            <Text>{brewDateLabel(displayedDay)} {calendarOpen ? '⌃' : '⌄'}</Text>
          </Button>
        </View>
        {calendarOpen && <BrewCalendar
          value={displayedDay}
          minimum={roastDay}
          onCancel={() => setCalendarOpen(false)}
          onConfirm={day => void changeBrewDay(day)}
        />}
        <View className="panel brew-detail-params">
          <View className="data-row">
            <Text className="data-row__label">粉量</Text>
            <Text className="data-row__value">{params.doseGrams} g</Text>
          </View>
          <View className="data-row">
            <Text className="data-row__label">注水量</Text>
            <Text className="data-row__value">{params.waterGrams} g</Text>
          </View>
          <View className="data-row">
            <Text className="data-row__label">粉水比</Text>
            <Text className="data-row__value">
              1 : {params.ratio?.toFixed(2) ?? '—'}
            </Text>
          </View>
          <View className="data-row">
            <Text className="data-row__label">{guide ? '计划时长' : '总时长'}</Text>
            <Text className="data-row__value">{params.brewSeconds} s</Text>
          </View>
          <View className="data-row">
            <Text className="data-row__label">水温</Text>
            <Text className="data-row__value">{params.temperature} ℃</Text>
          </View>
          {guide?.elapsedSeconds != null && <View className="data-row">
            <Text className="data-row__label">实际计时</Text>
            <Text className="data-row__value">{clockText(guide.elapsedSeconds)}</Text>
          </View>}
          {params.grindSetting && (
            <View className="data-row">
              <Text className="data-row__label">研磨</Text>
              <Text className="data-row__value">{params.grindSetting}</Text>
            </View>
          )}
          {!!equipmentNames.length && (
            <View className="data-row">
              <Text className="data-row__label">器具</Text>
              <Text className="data-row__value">{equipmentNames.join(' · ')}</Text>
            </View>
          )}
        </View>

        {editingNotes && (
          <View className="block">
            <Text className="section-title">编辑备注</Text>
            <View className="form">
              <View className="form__row form__row--block">
                <Text className="form__label">风味备注（Markdown）</Text>
                <Textarea
                  className="form__textarea"
                  value={editingNotes.note}
                  onInput={e => setEditingNotes({ ...editingNotes, note: e.detail.value })}
                />
              </View>
              <View className="form__row form__row--block">
                <Text className="form__label">评鉴内容（Markdown）</Text>
                <Textarea
                  className="form__textarea"
                  value={editingNotes.review}
                  onInput={e => setEditingNotes({ ...editingNotes, review: e.detail.value })}
                />
              </View>
            </View>
            <ActionBar hidden={calendarOpen}>
              <View className="btn btn--primary" onClick={saving ? undefined : saveNotes}>
                {saving ? '保存中…' : '保存备注'}
              </View>
              <View className="btn btn--ghost" onClick={saving ? undefined : () => setEditingNotes(undefined)}>
                取消
              </View>
            </ActionBar>
          </View>
        )}

        {!!noteText?.trim() && !editingNotes && (
          <View className="block">
            <Text className="section-title">风味备注</Text>
            <View className="panel">
              <Markdown source={noteText} />
            </View>
          </View>
        )}

        {/* 评鉴内容 */}
        {!!reviewText?.trim() && !editingNotes && (
          <View className="block">
            <Text className="section-title">评鉴内容</Text>
            <View className="panel">
              <Markdown source={reviewText} />
            </View>
          </View>
        )}

        {/* 图片备注 */}
        <View className="block">
          <View className="block__head">
            <Text className="section-title">冲煮照片</Text>
            <Text className="signal" onClick={addingImages || saving || images.length >= MAX_BREW_PHOTOS ? undefined : addImages}>
              {addingImages ? '处理中…' : `添加照片 ${images.length}/${MAX_BREW_PHOTOS}`}
            </Text>
          </View>
          {!!images.length && (
            <View className="img-grid">
              {images.map(img => (
                <View className="img-grid__item" key={img.id}>
                  <Image className="img-grid__img" src={img.url} mode="aspectFill"
                    onClick={() => void Taro.previewImage({ urls: images.map(item => item.url), current: img.url })} />
                </View>
              ))}
            </View>
          )}
        </View>

        {/* 曲线 */}
        <View className="block">
          <View className="block__head">
            <Text className="section-title">{guide ? '计划冲煮曲线' : '冲煮曲线'}</Text>
            <Text className="mono mute">
              {stats.duration}s · {stats.finalWeight}g
            </Text>
          </View>
          <View className="chart-box">
            <CurveChart points={curve.points} stages={curve.stages} height={240} showFlow />
          </View>
          <View className="stage-legend">
            {curve.stages.map((s, i) => (
              <View className="stage-legend__item" key={`${s.from}-${i}`}>
                <View
                  className="stage-legend__dot"
                  style={{ background: palette.stage[s.stage] }}
                />
                <Text className="mute">{s.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {!!flavor.descriptors?.length && (
          <View className="block">
            <Text className="section-title">本次品鉴风味</Text>
            <FlavorTags items={flavor.descriptors} />
          </View>
        )}

        {/* 风味雷达 */}
        {diagnosis && (
          <View className="block">
            <Text className="section-title">风味对照</Text>
            <View className="radar-wrap">
              <FlavorRadar actual={flavor.axes} baseline={diagnosis.baseline} size={280} />
            </View>
            <View className="panel">
              <View className="data-row">
                <Text className="data-row__label">判定</Text>
                <Text className="data-row__value">{diagnosis.verdictLabel}</Text>
              </View>
              <View className="data-row">
                <Text className="data-row__label">与基线吻合度</Text>
                <Text className="data-row__value">{diagnosis.matchScore} %</Text>
              </View>
              {diagnosis.prescriptions.slice(0, 3).map(p => (
                <View className="data-row" key={p.action}>
                  <Text className="data-row__label">{p.label}</Text>
                  <Text className="data-row__value">{p.delta ?? '—'}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
        {record && !editingNotes && (
          <ActionBar hidden={calendarOpen}>
            <View className="btn btn--ghost" onClick={() =>
              setEditingNotes({ note: noteText ?? '', review: reviewText ?? '' })
            }>编辑备注</View>
          </ActionBar>
        )}
        {!id && (
          <ActionBar hidden={calendarOpen}>
            <View className="btn btn--primary" onClick={saving || addingImages || calendarOpen || !beanId ? undefined : save}>
              {saving ? '保存中…' : '保存冲煮记录'}
            </View>
          </ActionBar>
        )}
      </View>
    </View>
  )
}
