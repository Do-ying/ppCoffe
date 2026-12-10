import ActionBar from '../../../components/action-bar'
import { useEffect, useRef, useState } from 'react'
import { Button, Input, Picker, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import BackBar from '../../../components/back-bar'
import { listBeanVisionModels, readBeanVisionCalls, readBeanVisionConfig, saveBeanVisionConfig } from '../../../services/beanVision'
import { useResolvedTheme } from '../../../store/useTheme'
import './index.scss'

export default function BeanVisionSettingsPage() {
  const { themeClass } = useResolvedTheme()
  const [config, setConfig] = useState(readBeanVisionConfig)
  const [lookup, setLookup] = useState(() => config.model ? { endpoint: config.endpoint, apiKey: config.apiKey } : undefined)
  const [modelResult, setModelResult] = useState<{ models: string[]; error?: string }>()
  const [calls, setCalls] = useState(readBeanVisionCalls)
  const keyEdited = useRef(false)
  const models = modelResult?.models ?? []
  const loading = Boolean(lookup && !modelResult)
  const selectedIndex = models.indexOf(config.model)

  useEffect(() => {
    if (!lookup) return
    let current = true
    listBeanVisionModels(lookup).then(models => {
      if (current) setModelResult({ models })
    }).catch(error => {
      if (current) setModelResult({ models: [], error: error instanceof Error ? error.message : '模型读取失败' })
    }).finally(() => {
      if (current) setCalls(readBeanVisionCalls())
    })
    return () => { current = false }
  }, [lookup])

  const updateConnection = (field: 'endpoint' | 'apiKey', value: string) => {
    if (field === 'apiKey') keyEdited.current = true
    setConfig(current => ({ ...current, [field]: value }))
    setLookup(undefined)
    setModelResult(undefined)
  }

  const loadModels = () => {
    if (loading) return
    keyEdited.current = false
    setModelResult(undefined)
    setLookup({ endpoint: config.endpoint, apiKey: config.apiKey })
  }

  const save = () => {
    try {
      saveBeanVisionConfig(config)
      if (!lookup) loadModels()
      void Taro.showToast({ title: '识别配置已保存', icon: 'success' })
    } catch (error) {
      void Taro.showToast({ title: error instanceof Error ? error.message : '配置保存失败', icon: 'none' })
    }
  }

  return (
    <View className={`page vision-settings ${themeClass}`}>
      <BackBar fallback="/pages/settings/index" />
      <View className="page__header"><Text className="page__title">豆卡识别</Text></View>
      <View className="page__body">
        <Text className="dim">识别时，只将所选照片发送至你填写的 OpenAI 兼容接口。</Text>
        <View className="form">
          <View className="form__row form__row--block">
            <Text className="form__label">接口地址</Text>
            <Input className="form__input" value={config.endpoint} placeholder="https://api.openai.com/v1"
              onInput={event => updateConnection('endpoint', event.detail.value)} />
          </View>
          <View className="form__row form__row--block">
            <Text className="form__label">API 密钥</Text>
            <Input className="form__input" password value={config.apiKey} placeholder="接口无需认证时可以留空"
              onInput={event => updateConnection('apiKey', event.detail.value)}
              onBlur={() => { if (keyEdited.current && config.apiKey.trim()) loadModels() }} />
          </View>
          <View className="form__row form__row--block">
            <View className="vision-model__head">
              <Text className="form__label">模型</Text>
              <Button className="vision-model__fetch" disabled={loading || undefined} onClick={loadModels}>
                {loading ? '读取中…' : '获取模型'}
              </Button>
            </View>
            {models.length > 0 && (
              <Picker mode="selector" className="vision-model__picker" range={models} value={Math.max(0, selectedIndex)}
                onChange={event => {
                  const model = models[Number(event.detail.value)]
                  if (model) setConfig(current => ({ ...current, model }))
                }}>
                <View className="vision-model__choice">
                  <Text>{selectedIndex >= 0 ? models[selectedIndex] : `从 ${models.length} 个模型中选择`}</Text>
                  <Text>›</Text>
                </View>
              </Picker>
            )}
            {modelResult && models.length === 0 && <Text className="vision-model__status">
              {modelResult.error ?? '接口没有返回可用模型，可手动填写模型名。'}
            </Text>}
            <Input className="form__input vision-model__manual" value={config.model} placeholder="也可手动填写图文模型名"
              onInput={event => setConfig(current => ({ ...current, model: event.detail.value }))} />
          </View>
        </View>
        <ActionBar>
          <Button className="btn btn--primary" onClick={save}>保存配置</Button>
        </ActionBar>
        <View className="block">
          <Text className="section-title">最近调用</Text>
          <View className="form">
            {(['chat/completions', 'models'] as const).map(resource => {
              const call = calls[resource]
              return (
                <View className="form__row form__row--block" key={resource}>
                  <Text>{resource === 'models' ? '获取模型' : '识别豆卡'}</Text>
                  {call ? <>
                    <Text className="vision-model__status">{call.outcome} · {call.status ? `HTTP ${call.status} · ` : ''}{(call.durationMs / 1000).toFixed(1)} 秒</Text>
                    <Text className="vision-model__status">{new Date(call.startedAt).toLocaleString('zh-CN', { hour12: false })} · {call.origin} · {call.path}</Text>
                    {call.detail && <Text className="vision-model__status">{call.detail}</Text>}
                    {call.code && <Text className="vision-model__status">错误码 {call.code}</Text>}
                    {call.requestId && <Text className="vision-model__status">请求 ID {call.requestId}</Text>}
                  </> : <Text className="vision-model__status">暂无调用记录</Text>}
                </View>
              )
            })}
          </View>
        </View>
      </View>
    </View>
  )
}
