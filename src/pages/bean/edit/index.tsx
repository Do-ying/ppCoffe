import ActionBar from '../../../components/action-bar'
import { useEffect, useRef, useState } from 'react'
import { View, Text, Input, Textarea, Image, Picker, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../services'
import { ROAST_LEVEL_LABELS, ROAST_LEVEL_OPTIONS } from '../../../domain/types'
import type { Bean, BeanKind } from '../../../domain/types'
import { BEAN_PRESETS, catalogNames, sameCatalogName, type BeanPreset } from '../../../domain/beanPresets'
import { calendarDate } from '../../../domain/rest'
import type { BeanCardReading } from '../../../domain/beanCard'
import { useFlavorCatalog } from '../../../store/useFlavorCatalog'
import { matchFlavorText, conflictingFlavor } from '../../../domain/flavor'
import { useResolvedTheme } from '../../../store/useTheme'
import { useRoasting } from '../../../store/useRoasting'
import { pickImages, type PickedImage } from '../../../platform/image'
import { uploadCoverImage } from '../../../services/uploads'
import { readBeanVisionConfig, recognizeBeanCard } from '../../../services/beanVision'
import { chartPalette } from '../../../styles/colors'
import BackBar from '../../../components/back-bar'
import FlavorTags from '../../../components/flavor-tags'
import ChoiceGrid from '../../../components/choice-grid'
import CatalogPicker, { optionsForNames, optionForPreset } from './catalog'
import BeanCardReview from './card-review'

import './index.scss'

const DIGITS = '0123456789'.split('')
const ALTITUDE_WHEELS = [DIGITS, DIGITS, DIGITS, DIGITS]

const ORIGIN_FIELDS = { country: '国家', region: '产区', farm: '庄园' } as const
type CatalogField = keyof typeof ORIGIN_FIELDS | 'preset' | 'variety'

const PROCESS_LABELS: Record<Bean['process'], string> = {
  washed: '水洗',
  natural: '日晒',
  honey: '蜜处理',
  anaerobic: '厌氧',
  other: '其他'
}

const KIND_LABELS: Record<BeanKind, string> = {
  purchased_roasted: '成品豆',
  green: '生豆'
}

const KIND_HINTS: Record<BeanKind, string> = {
  purchased_roasted: '购入即可冲煮',
  green: '按炉次记录烘焙'
}

const KIND_OPTIONS = (Object.keys(KIND_LABELS) as BeanKind[]).map(value => ({ value, label: KIND_LABELS[value], hint: KIND_HINTS[value] }))
const PROCESS_OPTIONS = (Object.keys(PROCESS_LABELS) as Bean['process'][]).map(value => ({ value, label: PROCESS_LABELS[value] }))

function cardValue(field: keyof BeanCardReading, value: string | number): string {
  if (field === 'kind') return KIND_LABELS[value as BeanKind]
  if (field === 'process') return PROCESS_LABELS[value as Bean['process']]
  if (field === 'roastLevel') return ROAST_LEVEL_LABELS[value as NonNullable<Bean['roastLevel']>]
  return String(value)
}

export default function BeanEditPage() {
  const { theme, themeClass } = useResolvedTheme()
  const roastingEnabled = useRoasting(s => s.enabled)
  const router = Taro.useRouter()
  const id = router.params.id

  const queryClient = useQueryClient()
  const { categories } = useFlavorCatalog()
  const { data: existing, isError } = useQuery({
    queryKey: ['bean', id],
    queryFn: () => api.getBean(id as string),
    enabled: !!id
  })
  const { data: library } = useQuery({ queryKey: ['beans'], queryFn: api.listBeans })

  const [catalogField, setCatalogField] = useState<CatalogField>()
  const [cardReading, setCardReading] = useState<BeanCardReading>()
  const recognizing = useRef(false)
  const [name, setName] = useState('')
  const [roaster, setRoaster] = useState('')
  const [country, setCountry] = useState('')
  const [region, setRegion] = useState('')
  const [farm, setFarm] = useState('')
  const [altitude, setAltitude] = useState('')
  const [variety, setVariety] = useState('')
  const [chosenProcess, setProcess] = useState<Bean['process'] | null>()
  const [roastChoice, setRoastLevel] = useState<Bean['roastLevel']>()
  const [roastDate, setRoastDate] = useState('')
  const [agtron, setAgtron] = useState('')
  const [weight, setWeight] = useState('200')
  const [remaining, setRemaining] = useState<string | undefined>()
  const [remainingEdited, setRemainingEdited] = useState(false)
  const [notes, setNotes] = useState('')
  const [flavorGuidance, setFlavorGuidance] = useState<NonNullable<Bean['flavorGuidance']>>([])
  /** 豆子类型：成品豆 / 生豆；旧数据为 undefined（待确认） */
  const [chosenKind, setKind] = useState<BeanKind>()
  /** 实付豆款（元）—— 展示用，保存时转成分 */
  const [purchaseCost, setPurchaseCost] = useState('')
  /** 封面图：保存前先上传，拿到对象键后再随表单提交 */
  const [pickedCover, setPickedCover] = useState<PickedImage>()
  const [removeExistingCover, setRemoveExistingCover] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const coverUrl = pickedCover?.path ?? (removeExistingCover ? null : existing?.imageUrl)
  const process = chosenProcess === undefined ? 'washed' : chosenProcess
  const roastLevel = roastChoice === undefined ? 'light' : roastChoice
  const kind = roastingEnabled && !existing?.kindLocked ? chosenKind : existing?.kind ?? 'purchased_roasted'
  const catalogPresets = [
    ...(library?.items ?? []).filter(bean => bean.id !== id).map(preset => ({ key: `bean:${preset.id}`, preset })),
    ...BEAN_PRESETS.map((preset, index) => ({ key: `preset:${index}`, preset }))
  ]
  const presets = catalogPresets.map(({ preset }) => preset)
  const countryPresets = country.trim() ? presets.filter(preset => sameCatalogName(preset.origin.country, country)) : []
  const matchingPresets = countryPresets.filter(preset => !region.trim() || sameCatalogName(preset.origin.region, region))
  const originOptions = {
    country: optionsForNames(presets.map(preset => preset.origin.country)),
    region: optionsForNames(countryPresets.map(preset => preset.origin.region ?? '')),
    farm: optionsForNames(matchingPresets.map(preset => preset.origin.farm ?? ''))
  }
  const originValues = { country, region, farm }
  const todayString = calendarDate(new Date())

  useEffect(() => {
    if (!existing || loaded) return
    const found = existing
      setName(found.name || '')
      setRoaster(found.roaster || '')
      setCountry(found.origin.country || '')
      setRegion(found.origin.region || '')
      setFarm(found.origin.farm || '')
      setAltitude(found.origin.altitudeMasl == null ? '' : String(found.origin.altitudeMasl))
      setVariety(found.origin.variety || '')
      setProcess(found.process)
      setRoastLevel(found.roastLevel ?? null)
      setRoastDate(found.roastDate ?? '')
      setAgtron(found.agtron == null ? '' : String(found.agtron))
      setWeight(String(found.weightGrams))
      setRemaining(String(found.remainingGrams ?? found.weightGrams))
      setNotes(found.notes || '')
      setFlavorGuidance(found.flavorGuidance ?? [])
      setKind(found.kind ?? undefined)
      setPurchaseCost(found.purchaseCostCents == null ? '' : String(found.purchaseCostCents / 100))
    setLoaded(true)
  }, [existing, loaded])

  const pickCover = async () => {
    try {
      const [picked] = await pickImages(1)
      if (picked) {
        setPickedCover(picked)
      }
    } catch (error) {
      void Taro.showToast({ title: error instanceof Error ? error.message : '无法读取图片', icon: 'none' })
    }
  }

  const applyPreset = async (preset?: BeanPreset) => {
    if (!preset) return
    const origin = preset.origin
    const nextAltitude = origin.altitudeMasl == null ? (preset.reference ? altitude : '') : String(origin.altitudeMasl)
    const nextProcess = preset.process ?? chosenProcess ?? null
    const previous = [country, region, farm, altitude, variety, chosenProcess]
    const next = [origin.country, origin.region, origin.farm, nextAltitude, origin.variety, nextProcess]
    const changed = ['国家', '产区', '庄园', '海拔', '树种', '处理方式'].filter((_, i) =>
      previous[i] && String(previous[i]) !== String(next[i] ?? '')
    )
    if (changed.length) {
      const { confirm } = await Taro.showModal({
        title: '带入豆子资料',
        content: `将更新${changed.join('、')}。豆子名称仍可手动调整。`,
        confirmText: '带入'
      })
      if (!confirm) return
    }
    if (!name.trim()) setName(preset.name)
    setCountry(origin.country)
    setRegion(origin.region ?? '')
    setFarm(origin.farm ?? '')
    setAltitude(nextAltitude)
    setVariety(origin.variety ?? '')
    setProcess(nextProcess)
    setCatalogField(undefined)
  }

  const changeCountry = (value: string) => {
    if (!sameCatalogName(country, value)) {
      setRegion('')
      setFarm('')
    }
    setCountry(value)
  }

  const changeRegion = (value: string) => {
    if (!sameCatalogName(region, value)) setFarm('')
    setRegion(value)
  }

  const scanCard = async () => {
    if (recognizing.current || saving) return
    const config = readBeanVisionConfig()
    if (!config.model) {
      await Taro.navigateTo({ url: '/pages/settings/bean-vision/index' })
      return
    }
    recognizing.current = true
    let image: PickedImage | undefined
    let message: string | undefined
    try {
      const [picked] = await pickImages(1)
      image = picked
      if (!image) return
      Taro.showLoading({ title: '正在识别豆卡', mask: true })
      const reading = await recognizeBeanCard(config, image)
      setCardReading(roastingEnabled && !existing?.kindLocked ? reading : { ...reading, kind: undefined })
      if (!roastingEnabled && reading.kind === 'green' && kind !== 'green') {
        message = '识别到生豆。如需按生豆录入，请先开启烘豆功能。'
      }
    } catch (error) {
      message = error instanceof Error ? error.message : (error as { errMsg?: string })?.errMsg ?? '无法读取豆卡照片'
    } finally {
      if (image) {
        Taro.hideLoading()
        if (image.path.startsWith('blob:')) URL.revokeObjectURL(image.path)
      }
      recognizing.current = false
    }
    if (message && !/cancel/i.test(message)) void Taro.showToast({ title: message, icon: 'none' })
  }

  const applyCard = (reading: BeanCardReading) => {
    if (reading.name) setName(reading.name)
    if (reading.kind) setKind(reading.kind)
    if (reading.country) changeCountry(catalogNames(reading.country)[0])
    if (reading.region) changeRegion(catalogNames(reading.region)[0])
    if (reading.farm) setFarm(catalogNames(reading.farm)[0])
    if (reading.variety) setVariety(catalogNames(reading.variety)[0])
    if (reading.altitudeMasl != null) setAltitude(String(reading.altitudeMasl))
    if (reading.process || chosenProcess === undefined) setProcess(reading.process ?? null)
    if (reading.roaster) setRoaster(reading.roaster)
    if ((roastingEnabled ? reading.kind ?? kind : kind) !== 'green') {
      if (reading.roastLevel || roastChoice === undefined) setRoastLevel(reading.roastLevel ?? null)
      if (reading.roastDate) setRoastDate(reading.roastDate)
      if (reading.agtron != null) setAgtron(String(reading.agtron))
    }
    if (reading.weightGrams != null) setWeight(String(reading.weightGrams))
    if (reading.flavors) {
      const matched = matchFlavorText(reading.flavors, categories)
      const next = [...flavorGuidance]
      let blocked = false
      for (const item of matched) {
        if (next.some(existing => existing.id === item.id)) continue
        if (conflictingFlavor(item, next, categories)) { blocked = true; continue }
        next.push(item)
      }
      setFlavorGuidance(next)
      if (blocked) void Taro.showToast({ title: '已保留原有风味，互斥项可在风味选择页调整', icon: 'none' })
    }
    const recognizedNotes = [reading.notes, reading.flavors ? `豆卡风味：${reading.flavors}` : undefined].filter((value): value is string => !!value)
    setNotes(current => {
      let next = current
      for (const note of recognizedNotes) {
        if (!next.includes(note)) next = [next, note].filter(value => value.trim()).join('\n')
      }
      return next
    })
    setCardReading(undefined)
  }

  const selectFlavors = async () => {
    if (saving) return
    await Taro.navigateTo({
      url: `/pages/bean/flavor/index?source=bean-edit${id ? `&id=${encodeURIComponent(id)}` : ''}`,
      events: { flavorsConfirmed: (items: NonNullable<Bean['flavorGuidance']>) => setFlavorGuidance(items) },
      success: result => result.eventChannel.emit('initialFlavors', flavorGuidance)
    })
  }

  const removeCover = () => {
    setPickedCover(undefined)
    setRemoveExistingCover(true)
  }

  const save = async () => {
    if (saving) return
    if (!name.trim()) {
      Taro.showToast({ title: '请填写豆子名称', icon: 'none' })
      return
    }
    if (!kind) {
      Taro.showToast({ title: '请选择豆子类型', icon: 'none' })
      return
    }
    if (!process) {
      Taro.showToast({ title: '请选择处理方式，未知可选「其他」', icon: 'none' })
      return
    }
    const grams = Number(weight)
    const remainingGrams = Number(remaining ?? weight)
    const countingStock = kind === 'purchased_roasted' && (!id || remainingEdited)
    if (!Number.isFinite(grams) || grams <= 0) {
      Taro.showToast({ title: '购入克数须为正数', icon: 'none' })
      return
    }
    if (countingStock &&
      (!Number.isFinite(remainingGrams) || remainingGrams < 0 || remainingGrams > grams)) {
      Taro.showToast({ title: '剩余克数须在 0 和购入克数之间', icon: 'none' })
      return
    }
    const costText = purchaseCost.trim()
    if (costText && !/^\d+(\.\d{1,2})?$/.test(costText)) {
      Taro.showToast({ title: '请填写有效豆款，最多两位小数', icon: 'none' })
      return
    }
    const costCents = costText ? Math.round(Number(costText) * 100) : null
    const altitudeMasl = altitude.trim() ? Number(altitude) : undefined
    if (altitudeMasl !== undefined && !Number.isInteger(altitudeMasl)) {
      Taro.showToast({ title: '海拔请填写整数米', icon: 'none' })
      return
    }
    const agtronValue = kind === 'purchased_roasted' && agtron.trim() ? Number(agtron) : null
    if (agtronValue !== null && (!Number.isSafeInteger(agtronValue) || agtronValue < 0)) {
      Taro.showToast({ title: 'Agtron 请填写非负整数', icon: 'none' })
      return
    }

    const payload: Partial<Bean> = {
      name: name.trim(),
      kind,
      roaster: roaster.trim(),
      origin: {
        country: country.trim(),
        region: region.trim() || undefined,
        farm: farm.trim() || undefined,
        altitudeMasl,
        variety: variety.trim() || undefined
      },
      process,
      // 生豆的烘焙度与烘焙日期按炉填写，这一层留空
      roastLevel: kind === 'green' ? undefined : roastLevel,
      roastDate: kind === 'green' ? null : roastDate || null,
      agtron: agtronValue,
      weightGrams: grams,
      ...(countingStock && { remainingGrams }),
      purchaseCostCents: costCents,
      notes: notes.trim(),
      flavorGuidance
    }
    setSaving(true)
    let newImageKey: string | undefined
    try {
      if (pickedCover) {
        const uploaded = await uploadCoverImage('bean', pickedCover.path, pickedCover.size)
        newImageKey = uploaded.objectKey
        payload.sourceFileKey = newImageKey
        payload.imageUrl = null
      } else if (removeExistingCover) {
        payload.sourceFileKey = null
        payload.imageUrl = null
      }
      if (id) await api.updateBean(id, payload)
      else await api.createBean(payload)
      newImageKey = undefined
      void queryClient.invalidateQueries({ queryKey: ['beans'] })
      void queryClient.invalidateQueries({ queryKey: ['bean', id] })
      void queryClient.invalidateQueries({ queryKey: ['summary'] })
      Taro.showToast({ title: '已保存', icon: 'success' })
      await Taro.navigateBack()
    } catch (e: unknown) {
      if (newImageKey) void api.deleteUpload(newImageKey).catch(() => {})
      const message = e instanceof Error ? e.message : '保存失败'
      Taro.showToast({ title: message, icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  if (id && !loaded) {
    return (
      <View className={`page bean-edit ${themeClass}`}>
        <BackBar fallback="/pages/home/index" />
        <Text>{isError ? '读取豆子失败' : '加载中…'}</Text>
      </View>
    )
  }

  if (cardReading) {
    return (
      <View className={`page bean-edit ${themeClass}`}>
        <BeanCardReview reading={cardReading} display={cardValue} color={chartPalette(theme).signal}
          current={{ name, kind: kind && KIND_LABELS[kind], country, region, farm, variety, roaster, roastDate, agtron,
            flavors: flavorGuidance.map(item => item.label).join('、'),
            weightGrams: id || weight !== '200' ? weight : undefined, altitudeMasl: altitude, notes,
            process: chosenProcess ? PROCESS_LABELS[chosenProcess] : undefined,
            roastLevel: roastChoice ? ROAST_LEVEL_LABELS[roastChoice] : undefined }}
          onApply={applyCard} onCancel={() => setCardReading(undefined)} />
      </View>
    )
  }

  if (catalogField) {
    const label = catalogField === 'preset' ? '豆子资料库' : catalogField === 'variety' ? '树种' : ORIGIN_FIELDS[catalogField]
    const options = catalogField === 'preset' ? catalogPresets.map(({ key, preset }) => optionForPreset(key, preset)) : catalogField === 'variety'
      ? optionsForNames([...presets.map(preset => preset.origin.variety ?? ''), '波旁'])
      : originOptions[catalogField]
    const value = catalogField === 'preset' ? undefined : catalogField === 'variety' ? variety : originValues[catalogField]
    return (
      <View className={`page bean-edit ${themeClass}`}>
        <CatalogPicker
          key={catalogField}
          label={label}
          options={options}
          value={value}
          location={catalogField === 'region' ? (country || '尚未选择国家')
            : catalogField === 'farm' ? [country, region].filter(Boolean).join(' › ') : undefined}
          allowManual={catalogField !== 'preset'}
          onCancel={() => setCatalogField(undefined)}
          onConfirm={selection => {
            if (catalogField === 'preset') {
              void applyPreset(catalogPresets.find(entry => entry.key === selection)?.preset)
              return
            }
            if (catalogField === 'country') changeCountry(selection)
            if (catalogField === 'region') changeRegion(selection)
            if (catalogField === 'farm') setFarm(selection)
            if (catalogField === 'variety') setVariety(selection)
            setCatalogField(undefined)
          }}
        />
      </View>
    )
  }

  return (
    <View className={`page bean-edit ${themeClass}`}>
      <BackBar fallback="/pages/home/index" />
      <View className="page__header">
        <Text className="eyebrow">{id ? 'EDIT BEAN' : 'NEW BEAN'}</Text>
        <Text className="page__title">{id ? '编辑豆子' : '添加豆子'}</Text>
      </View>

      <View className="page__body">
        <Button className="catalog-entry" onClick={() => void scanCard()}>识别豆卡 <Text>›</Text></Button>
        <Button className="catalog-entry" onClick={() => setCatalogField('preset')}>从豆子资料库带入 <Text>›</Text></Button>

        {roastingEnabled && <View className="block">
          <Text className="section-title">豆子类型</Text>
          {existing?.kindLocked && kind
            ? <Text className="param__hint mute">{KIND_LABELS[kind]} · 已有冲煮、烘焙或养豆记录，不能更改类型</Text>
            : <ChoiceGrid label="豆子类型" value={kind} options={KIND_OPTIONS} onChange={setKind} />}
          {id && !kind && <Text className="param__hint warn">这支豆子还没有确认类型，确认后才能记录冲煮与烘焙</Text>}
        </View>}

        <View className="block">
          <Text className="section-title">基本信息</Text>
          <View className="form">
            <View className="form__row">
              <Text className="form__label">名称</Text>
              <Input
                className="form__input"
                value={name}
                placeholder="如 耶加雪菲 · 科契尔 水洗 G1"
                onInput={e => setName(e.detail.value)}
              />
            </View>
            <View className="form__row">
              <Text className="form__label">烘焙商</Text>
              <Input
                className="form__input"
                value={roaster}
                placeholder="可选"
                onInput={e => setRoaster(e.detail.value)}
              />
            </View>
          </View>
        </View>

        <View className="block">
          <Text className="section-title">产地</Text>
          <View className="form">
            {(Object.keys(ORIGIN_FIELDS) as (keyof typeof ORIGIN_FIELDS)[]).map(field => (
              <Button className="form__row catalog-field" key={field} onClick={() => setCatalogField(field)}>
                <Text className="form__label">{ORIGIN_FIELDS[field]}</Text>
                <Text className="catalog-field__value">{catalogNames(originValues[field])[0] || '选择或手动填写'}</Text>
                <Text className="signal">›</Text>
              </Button>
            ))}
          </View>
        </View>

        <View className="block">
          <Text className="section-title">豆子属性</Text>
          <View className="form">
            <Button className="form__row catalog-field" onClick={() => setCatalogField('variety')}>
              <Text className="form__label">树种</Text>
              <Text className="catalog-field__value">{catalogNames(variety)[0] || '选择或手动填写'}</Text>
              <Text className="signal">›</Text>
            </Button>
            <View className="form__row">
              <Text className="form__label">海拔</Text>
              <Input className="form__input" value={altitude} type="number" placeholder="米，可留空" onInput={e => setAltitude(e.detail.value)} />
              <Picker
                mode="multiSelector"
                range={ALTITUDE_WHEELS}
                value={(/^\d{1,4}$/.test(altitude) ? altitude.padStart(4, '0') : '1950').split('').map(Number)}
                onChange={e => setAltitude(String(Number((e.detail.value as number[]).join(''))))}
              >
                <Text className="bean-edit__picker signal">滚轮选取</Text>
              </Picker>
            </View>
          </View>
        </View>

        <View className="block">
          <Text className="section-title">处理方式</Text>
          <ChoiceGrid label="处理方式" value={process} options={PROCESS_OPTIONS} onChange={setProcess} />
        </View>

        <View className="block bean-edit__flavors">
          <View className="block__head">
            <Text className="section-title">风味指导</Text>
            <Button className="bean-edit__flavor-add" onClick={() => void selectFlavors()}>添加风味</Button>
          </View>
          <FlavorTags items={flavorGuidance} onRemove={item => setFlavorGuidance(current => current.filter(entry => entry.id !== item.id))} disabled={saving} />
          {!flavorGuidance.length && <Text className="param__hint dim">手动选择，或从豆卡识别结果中带入风味</Text>}
        </View>

        <View className="block">
          <Text className="section-title">购入信息</Text>
          <View className="form">
            <View className="form__row">
              <Text className="form__label">购入克数</Text>
              <Input
                className="form__input"
                value={weight}
                placeholder="克"
                onInput={e => setWeight(e.detail.value)}
              />
            </View>
            <View className="form__row">
              <Text className="form__label">实付豆款</Text>
              <Input
                className="form__input"
                value={purchaseCost}
                placeholder="元，可留空"
                onInput={e => setPurchaseCost(e.detail.value)}
              />
            </View>
            {kind === 'purchased_roasted' && (
              <View className="form__row">
                <Text className="form__label">剩余克数</Text>
                <Input
                  className="form__input"
                  value={remaining ?? weight}
                  onInput={e => { setRemainingEdited(true); setRemaining(e.detail.value) }}
                />
              </View>
            )}
          </View>
          {kind === 'green' && (
            <Text className="param__hint mute">
              生豆按购入批次登记库存，每炉烘焙会扣减剩余量
            </Text>
          )}
        </View>

        {/* 封面图：选填一张 */}
        <View className="block">
          <View className="block__head">
            <Text className="section-title">封面图片</Text>
            {coverUrl && (
              <Text className="mute" onClick={saving ? undefined : removeCover}>
                移除
              </Text>
            )}
          </View>
          {coverUrl ? (
            <View className="cover">
              <Image className="cover__img" src={coverUrl} mode="aspectFill" />
              <View
                className="btn btn--ghost cover__btn"
                onClick={saving ? undefined : pickCover}
              >
                更换图片
              </View>
            </View>
          ) : (
            <View
              className="cover cover--empty"
              onClick={saving ? undefined : pickCover}
            >
              <Text className="cover__hint">
                选择一张图片（可选）
              </Text>
            </View>
          )}
        </View>

        <View className="block">
          <Text className="section-title">{kind === 'purchased_roasted' ? '烘焙信息' : '豆子备注'}</Text>
          {kind === 'purchased_roasted' && (
            <View className="bean-roast-options">
              <Text className="form__label">烘焙度</Text>
              <ChoiceGrid label="烘焙度" value={roastLevel} options={ROAST_LEVEL_OPTIONS} onChange={setRoastLevel} />
            </View>
          )}
          <View className="form">
            {kind === 'purchased_roasted' && <>
              <View className="form__row">
                <Text className="form__label">烘焙日期</Text>
                <Picker className="bean-edit__date" mode="date" value={roastDate || todayString} onChange={e => setRoastDate(String(e.detail.value))}>
                  <Text className="bean-edit__picker signal">{roastDate || '选择日期（可留空）'}</Text>
                </Picker>
                {roastDate && <Text className="bean-edit__picker dim" onClick={() => setRoastDate('')}>清空</Text>}
              </View>
              <View className="form__row">
                <Text className="form__label">Agtron</Text>
                <Input className="form__input" type="number" placeholder="可选" value={agtron} onInput={e => setAgtron(e.detail.value)} />
              </View>
            </>}
            <View className="form__row form__row--block">
              <Text className="form__label">备注</Text>
              <Textarea
                className="form__textarea"
                value={notes}
                placeholder="可选"
                onInput={e => setNotes(e.detail.value)}
              />
            </View>
          </View>
          {kind && <Text className="param__hint mute">
            {kind === 'green'
              ? '生豆的烘焙曲线记录在具体的烘焙批次上'
              : '烘焙日期决定养豆期提示，留空则显示「烘焙日期未知」'}
          </Text>}
        </View>

        <ActionBar>
          <View className="btn btn--primary" onClick={saving ? undefined : save}>
            {saving ? '保存中…' : '保存豆子'}
          </View>
        </ActionBar>
      </View>
    </View>
  )
}
