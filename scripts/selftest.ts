import { recommendFlavorColor, resolveFlavorColor, mixFlavorColors, flavorContrast, flavorTextColor, tintFlavorColor } from '../src/domain/flavorColor.ts'
/**
 * domain 层自检脚本
 *
 * domain/ 是纯函数层（无 Taro / React 依赖），可以直接在 Node 里跑。
 * 运行：node scripts/selftest.mjs（或 npm run selftest）
 */

import assert from 'node:assert'
import { BREW_METHODS, METHOD_MAP, calcRatio, validateParams } from '../src/domain/methods.ts'
import { generatePlanCurve, generateKeypointCurve, computeFlow, curveStats } from '../src/domain/curve/generate.ts'
import { computeRoR, developmentSeconds, computeDTR, computePhaseRatio, computeWeightLoss, parseArtisanAlog } from '../src/domain/curve/roast.ts'
import { diagnose } from '../src/domain/diagnosis/index.ts'
import { matchScore, axesDelta, matchFlavorText, conflictingFlavor, mixedFlavorColor, flavorChoiceColor, upgradeFlavorColors, FLAVOR_CATEGORIES, flavorEnglish, validateFlavorCategories, flavorChoiceLabel, type FlavorCategory, type FlavorChoice } from '../src/domain/flavor.ts'
import { BUILTIN_RECIPES, builtInRecipesFor, guideCurve, scaleBrewSteps, toBrewSteps, fromBrewSteps } from '../src/domain/brewGuide.ts'
import { BEAN_REFERENCES } from '../src/domain/beanReference.ts'
import { catalogNames, sameCatalogName } from '../src/domain/beanPresets.ts'
import { parseBeanCard } from '../src/domain/beanCard.ts'
import { peakDates, restStageInfo, validPeakWindow } from '../src/domain/rest.ts'
import { finishedBean, roastedStock } from '../src/domain/stock.ts'
import type { Bean, BrewRecord, RoastBatch, RoastEvent } from '../src/domain/types.ts'
import { createCoffeeHandler, type CoffeeData } from '../src/mock/db.ts'
import { readBackup } from '../src/services/browserBackup.ts'

let passed = 0
function test(name, fn) {
  try {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (e) {
    console.error(`  ✗ ${name}`)
    console.error(`    ${e.message}`)
    process.exitCode = 1
  }
}

console.log('\n[1] 冲煮方式元数据')

test('11 种冲煮方式全部具备必要字段', () => {
  assert.strictEqual(BREW_METHODS.length, 11)
  BREW_METHODS.forEach(m => {
    assert.ok(m.name, `${m.id} 缺少名称`)
    assert.ok(m.grindHint, `${m.id} 缺少研磨提示`)
    assert.ok(m.flavorBaseline, `${m.id} 缺少风味基线`)
    assert.ok(m.defaultSteps.length >= 2, `${m.id} 缺少注水计划`)
    Object.values(m.flavorBaseline).forEach(v => {
      assert.ok(v >= 0 && v <= 10, `${m.id} 基线值越界: ${v}`)
    })
  })
})

test('方式 id 唯一', () => {
  const ids = BREW_METHODS.map(m => m.id)
  assert.strictEqual(new Set(ids).size, ids.length)
})

test('粉水比按方式落在建议区间内', () => {
  const v60 = METHOD_MAP['pour_over_v60']
  const ratio = calcRatio({ doseGrams: 15, waterGrams: 250 })
  assert.strictEqual(ratio, 16.67)
  assert.ok(ratio >= v60.params.ratio.range[0] && ratio <= v60.params.ratio.range[1])
})

test('越界参数能被检出', () => {
  const issues = validateParams('pour_over_v60', { temperature: 60 })
  assert.ok(issues.some(i => i.field === 'temperature'))
})

console.log('\n[2] 曲线生成')

test('分段方案缩放水量，等待和滴滤段保持水平', () => {
  const recipe = BUILTIN_RECIPES.find(item => item.id === 'v60_pulsed')!
  const steps = scaleBrewSteps(recipe, 225)
  assert.deepStrictEqual(steps.map(step => step.toGrams), [34, 34, 135, 225, 225])
  assert.deepStrictEqual(steps.map(step => step.atSecond), [12, 35, 65, 95, 165])
  const curve = guideCurve(recipe, steps, 161)
  assert.ok(curve.points.slice(13, 36).every(point => point.flow === 0 && point.w === 34))
  assert.ok(curve.points.slice(96).every(point => point.flow === 0 && point.w === 225))
  assert.strictEqual(curve.meta?.guide?.elapsedSeconds, 161)
  assert.strictEqual(curve.meta?.guide?.plannedSeconds, 165)
})

test('各滤杯有对应的方案，长时冷萃保留阶段端点并限制采样量', () => {
  const [kalita] = builtInRecipesFor('pour_over_kalita')
  assert.equal(kalita.method, 'pour_over_kalita')
  assert.equal(scaleBrewSteps(kalita, 250).at(-1)?.atSecond, 180)
  const [coldBrew] = builtInRecipesFor('cold_brew')
  const steps = scaleBrewSteps(coldBrew, 1000)
  const curve = guideCurve(coldBrew, steps)
  assert.ok(curve.points.length <= 902)
  assert.equal(curve.points[1].t, steps[0].atSecond)
  assert.equal(curve.points.at(-1)?.t, 54000)
  assert.equal(curve.points.at(-1)?.w, 1000)
})

test('plan 曲线：重量单调不减，终点等于目标水量', () => {
  const m = METHOD_MAP['pour_over_v60']
  const curve = generatePlanCurve(m.defaultSteps, 165)
  assert.ok(curve.points.length > 100, '采样点过少')
  for (let i = 1; i < curve.points.length; i++) {
    assert.ok(
      curve.points[i].w >= curve.points[i - 1].w - 0.01,
      `第 ${i} 点重量下降: ${curve.points[i - 1].w} → ${curve.points[i].w}`
    )
  }
  const last = curve.points[curve.points.length - 1]
  assert.ok(Math.abs(last.w - 250) < 1, `终点重量 ${last.w} 不等于 250`)
  assert.strictEqual(last.t, 165)
})

test('plan 曲线：阶段区间正确覆盖时间轴', () => {
  const m = METHOD_MAP['pour_over_v60']
  const curve = generatePlanCurve(m.defaultSteps, 165)
  assert.ok(curve.stages.length >= 3)
  assert.strictEqual(curve.stages[0].stage, 'bloom')
  assert.strictEqual(curve.stages[0].from, 0)
  const bloomPoints = curve.points.filter(p => p.stage === 'bloom')
  assert.ok(bloomPoints.length > 0, '闷蒸段没有点')
})

test('瞬时流速：结束点为 0，峰值出现在注水阶段', () => {
  const m = METHOD_MAP['pour_over_v60']
  const curve = generatePlanCurve(m.defaultSteps, 165)
  const stats = curveStats(curve)
  assert.strictEqual(stats.duration, 165)
  assert.ok(stats.peakFlow > 0, '峰值流速应为正')
  const last = curve.points[curve.points.length - 1]
  assert.ok(last.flow < 0.5, `结束流速 ${last.flow} 应接近 0`)
})

test('keypoint 曲线：插值后首尾对齐输入点', () => {
  const curve = generateKeypointCurve([
    { t: 0, w: 0 },
    { t: 30, w: 45 },
    { t: 90, w: 250 }
  ])
  assert.ok(curve.points.length > 80)
  const first = curve.points[0]
  const last = curve.points[curve.points.length - 1]
  assert.strictEqual(first.t, 0)
  assert.ok(Math.abs(last.w - 250) < 1, `终点 ${last.w}`)
  assert.strictEqual(last.t, 90)
})

test('流速计算对空输入不崩溃', () => {
  assert.deepStrictEqual(computeFlow([]), [])
})

console.log('\n[3] 风味诊断')

const v60 = METHOD_MAP['pour_over_v60']
const base = v60.flavorBaseline

test('吻合度：与基线完全一致时为 100', () => {
  assert.strictEqual(matchScore(base, base), 100)
})

test('偏差方向计算正确', () => {
  const d = axesDelta(
    { ...base, acidity: base.acidity + 3 },
    base
  )
  assert.strictEqual(d.acidity, 3)
})

test('尖酸 + 缺甜 → 判定为萃取不足', () => {
  const d = diagnose(v60, {
    axes: { ...base, acidity: 9, sweetness: base.sweetness - 3, balance: base.balance - 2 },
    descriptors: [],
    defects: [],
    tempStage: 'warm',
    overall: 6,
    note: ''
  })
  assert.strictEqual(d.verdict, 'under_extracted')
  assert.ok(d.prescriptions.length > 0)
  assert.ok(d.prescriptions.some(p => p.action === 'grind_finer'), '应给出研磨调细建议')
})

test('醇厚过高 + 余韵短 → 判定为萃取过度', () => {
  const d = diagnose(v60, {
    axes: { ...base, body: base.body + 4, aftertaste: base.aftertaste - 3, balance: base.balance - 3 },
    descriptors: [],
    defects: [],
    tempStage: 'warm',
    overall: 6,
    note: ''
  })
  assert.strictEqual(d.verdict, 'over_extracted')
  assert.ok(d.prescriptions.some(p => p.action === 'grind_coarser'))
})

test('全部低于基线 → 判定为风味平淡', () => {
  const low = { acidity: 1, sweetness: 2, body: 2, flavor: 3, aftertaste: 2, balance: 2 }
  const d = diagnose(v60, {
    axes: low,
    descriptors: [],
    defects: [],
    tempStage: 'warm',
    overall: 2,
    note: ''
  })
  assert.strictEqual(d.verdict, 'flat')
})

test('风味吻合时给出保持建议', () => {
  const d = diagnose(v60, {
    axes: { ...base },
    descriptors: [],
    defects: [],
    tempStage: 'warm',
    overall: 7,
    note: ''
  })
  assert.strictEqual(d.verdict, 'ok')
  assert.strictEqual(d.prescriptions[0].action, 'keep')
  assert.strictEqual(d.matchScore, 100)
})

test('缺陷标记会触发烘焙检查建议', () => {
  const d = diagnose(v60, {
    axes: { ...base },
    descriptors: [],
    defects: [{ id: 'burnt', label: '焦糊', severity: 2 }],
    tempStage: 'warm',
    overall: 7,
    note: ''
  })
  assert.ok(d.prescriptions.some(p => p.action === 'check_roast'))
})

console.log('\n[4] 烘焙曲线')

test('DTR = (下豆 - 一爆) / 总时长', () => {
  const events = [
    { type: 'charge', atSecond: 0, temperature: 205 },
    { type: 'turningPoint', atSecond: 78, temperature: 108 },
    { type: 'dryEnd', atSecond: 240, temperature: 158 },
    { type: 'firstCrack', atSecond: 348, temperature: 201 },
    { type: 'drop', atSecond: 512, temperature: 216 }
  ]
  const dtr = computeDTR(events, 512)
  assert.strictEqual(dtr, 32)
  const ratio = computePhaseRatio(events, 512)
  assert.strictEqual(ratio.drying, 46.9)
  assert.strictEqual(ratio.development, 32)
  assert.ok(Math.abs(ratio.maillard - 21.1) < 0.2)
})

test('失重率计算正确', () => {
  assert.strictEqual(computeWeightLoss(500, 425), 15)
})

test('RoR：线性升温 10℃/min → 约 10', () => {
  const points = []
  for (let t = 0; t <= 300; t += 5) {
    points.push({ t, bt: 100 + t * (10 / 60) })
  }
  const ror = computeRoR(points)
  const mid = ror[Math.floor(ror.length / 2)]
  assert.ok(Math.abs(mid - 10) < 0.6, `RoR=${mid}`)
})

test('Artisan .alog 解析：能读出数据行与豆温', () => {
  const alog = [
    '# Software: Artisan v2.6.4',
    '# FORMAT: Artisan Scope',
    '# Time\tBean Temp\tEnv Temp\tRoR Rate',
    '0.0\t205.0\t180.0\t0.0',
    '10.0\t180.0\t175.0\t12.5',
    '20.0\t160.0\t170.0\t10.0'
  ].join('\n')
  const { points, warnings } = parseArtisanAlog(alog)
  assert.strictEqual(points.length, 3)
  assert.strictEqual(points[0].bt, 205)
  assert.ok(warnings.length >= 1, '未解析到事件时应给出提示')
})

console.log('\n[5] 豆子资料库与豆卡识别')

test('资料库区分栽培产地、命名庄园和生产者，并支持双语与别名查找', () => {
  assert.equal(BEAN_REFERENCES.length, 36)
  assert.equal(new Set(BEAN_REFERENCES.map(entry => entry.origin.country)).size, 20)
  assert.deepEqual(BEAN_REFERENCES.filter(entry => entry.origin.region === '夏威夷大岛科纳')
    .map(entry => entry.origin.farm), ['Greenwell Farms', 'Mauka Estate'])
  assert.equal(BEAN_REFERENCES.find(entry => entry.name === '74158')?.origin.farm, undefined)
  assert.equal(catalogNames('Caturra')[0], '卡杜拉')
  assert.ok(sameCatalogName('Hacienda La Esmeralda', '翡翠庄园'))
  assert.ok(sameCatalogName('蕙兰省', 'Huila'))
})

test('成品豆卡支持日期、Agtron 和重量，保留未识别字段', () => {
  const reading = parseBeanCard('名称｜Gargari Gutity 74110\n豆子类型｜purchased_roasted\n树种｜74110\n处理方式｜washed\n海拔｜2349+\n烘焙度｜light\n烘焙日期｜2026-11-17\nAgtron｜90\n购入克数｜200')
  assert.equal(reading.kind, 'purchased_roasted')
  assert.equal(reading.variety, '74110')
  assert.equal(reading.altitudeMasl, undefined)
  assert.equal(reading.roastDate, '2026-11-17')
  assert.equal(reading.agtron, 90)
  assert.equal(reading.weightGrams, 200)
})

test('生豆不会带入烘焙字段，冲突和不规范值不会填入表单', () => {
  const reading = parseBeanCard('豆子类型|green\n树种｜74112、74110\n海拔|2300\n烘焙度|light\nAgtron|98\n烘焙日期|2026-02-30\n购入克数|100\n购入克数|200')
  assert.equal(reading.variety, '74112、74110')
  assert.equal(reading.altitudeMasl, 2300)
  assert.equal(reading.roastLevel, undefined)
  assert.equal(reading.roastDate, undefined)
  assert.equal(reading.agtron, undefined)
  assert.equal(reading.weightGrams, undefined)
  assert.throws(() => parseBeanCard('豆子类型｜\n未知字段｜示例'), /没有识别出/)
})

test('豆卡风味字段支持中英文匹配并保留未匹配内容', () => {
  const reading = parseBeanCard('名称｜测试豆\n风味｜Sweet orange、茉莉花、未知香气')
  const matches = matchFlavorText(reading.flavors ?? '')
  assert.deepEqual(matches.map(item => item.id).sort(), ['jasmine', 'orange'])
  assert.ok(reading.flavors?.includes('未知香气'))
})

test('大致风味只与自身后代互斥，其他分支仍可累加', () => {
  const fruit: FlavorChoice = { id: 'category:fruity', label: '水果', category: 'fruity', level: 'category' }
  const citrus: FlavorChoice = { id: 'subcategory:fruity/citrus', label: '柑橘类', category: 'fruity', subcategory: 'citrus', level: 'subcategory' }
  const orange = { id: 'orange', label: '甜橙', category: 'fruity' }
  const berry = { id: 'blueberry', label: '蓝莓', category: 'fruity' }
  const floral: FlavorChoice = { id: 'category:floral', label: '花香', category: 'floral', level: 'category' }
  assert.equal(conflictingFlavor(orange, [fruit]), fruit)
  assert.equal(conflictingFlavor(fruit, [orange]), orange)
  assert.equal(conflictingFlavor(orange, [citrus]), citrus)
  assert.equal(conflictingFlavor(citrus, [orange]), orange)
  assert.equal(conflictingFlavor(berry, [citrus]), undefined)
  assert.equal(conflictingFlavor(floral, [fruit]), undefined)
  assert.equal(conflictingFlavor(orange, [orange]), undefined)
})

test('豆卡使用每个具体风味等比例混色，选择顺序与重复标签不改变结果', () => {
  const orange = { id: 'orange', label: '甜橙', category: 'fruity' }
  const blueberry = { id: 'blueberry', label: '蓝莓', category: 'fruity' }
  const jasmine = { id: 'jasmine', label: '茉莉', category: 'floral' }
  assert.equal(flavorChoiceColor(orange), '#DE822D')
  assert.equal(flavorChoiceColor(blueberry), '#5968AD')
  const blend = mixedFlavorColor([orange, blueberry])
  assert.equal(blend, mixedFlavorColor([blueberry, orange]))
  assert.equal(blend, mixedFlavorColor([orange, blueberry, orange]))
  assert.notEqual(blend, flavorChoiceColor(orange))
  assert.notEqual(blend, flavorChoiceColor(blueberry))
  assert.equal(mixedFlavorColor([orange]), '#DE822D')
  assert.equal(mixedFlavorColor([]), undefined)
  assert.equal(mixedFlavorColor([orange, jasmine, blueberry]), mixedFlavorColor([blueberry, orange, jasmine]))
  assert.notEqual(mixedFlavorColor([orange, jasmine]), mixedFlavorColor([orange, jasmine, blueberry]))
  assert.equal(mixFlavorColors(['#123456', '#123456']), '#123456')
  assert.equal(mixFlavorColors(['#FFFFFF', '#000000']), '#636363')
  assert.equal(flavorEnglish({ id: 'sweet_basic', label: '糖类' }), 'Sugar')
})

test('B 配色的具体风味独立取色，文字对比度达标', () => {
  for (const cat of FLAVOR_CATEGORIES) {
    for (const node of [cat, ...cat.subcategories, ...cat.subcategories.flatMap(group => group.descriptors)]) {
      const color = resolveFlavorColor(node, cat.color)
      for (const amount of [1, .93, .91]) {
        const fill = tintFlavorColor(color, amount)
        assert.ok(flavorContrast(fill, flavorTextColor(fill)) >= 4.5)
      }
    }
  }
})

test('名称匹配颜色并固定，未知风味在父级色系内稳定推荐，迁移不恢复已删除的分类', () => {
  assert.equal(recommendFlavorColor({ id: 'new', label: '石榴' }), '#B4475C')
  assert.equal(recommendFlavorColor({ id: 'new', label: '', labelEn: 'Citrus' }), '#D79A2F')
  assert.equal(recommendFlavorColor({ id: 'new', label: '未知', labelEn: 'Pomegranate' }), '#B4475C')
  assert.equal(recommendFlavorColor({ id: 'new', label: '蜂蜜' }), '#C69E37')
  assert.equal(recommendFlavorColor({ id: 'new', label: '木屑' }), '#A58158')
  const unknown = { id: 'custom', label: '自定义香气' }
  assert.equal(recommendFlavorColor(unknown, '#A17F56'), recommendFlavorColor({ ...unknown, label: '改名' }, '#A17F56'))
  const original: FlavorCategory[] = [{ id: 'fruity', label: '水果', color: '#DF8050', subcategories: [{ id: 'custom', label: '自定义', descriptors: [
    { id: 'manual', label: '新名称', color: '#123456', colorMode: 'fixed' }, { id: 'follow', label: '跟随', colorMode: 'inherit' }
  ] }] }]
  const updated = upgradeFlavorColors(original)
  assert.equal(updated.length, 1)
  assert.equal(updated[0].color, '#C14A5A')
  assert.equal(updated[0].subcategories[0].descriptors[0].color, '#123456')
  const parent = { ...updated[0].subcategories[0], color: '#654321' }
  assert.equal(resolveFlavorColor(parent.descriptors[1], parent.color), '#654321')
  assert.deepEqual(updated, upgradeFlavorColors(updated))
  assert.equal(upgradeFlavorColors([{ ...original[0], colorMode: 'fixed' }])[0].color, '#DF8050')
})

test('AI 风味兼容中英文别名和备注中的显式风味段，具体词优先于方向词', () => {
  const reading = parseBeanCard('名称｜测试豆\nFlavor notes｜Sweet orange、Cardamom、Rosemary、未知香气')
  assert.ok(reading.flavors?.includes('未知香气'))
  assert.deepEqual(matchFlavorText(reading.flavors ?? '').map(item => item.id).sort(), ['cardamom', 'orange'])
  const fallback = parseBeanCard('备注｜生产者资料；风味：白色花香、柑橘类、蜂蜜、未知香气')
  assert.ok(fallback.flavors?.includes('未知香气'))
  assert.deepEqual(matchFlavorText(fallback.flavors ?? '').map(item => item.id).sort(), ['category:floral', 'honey', 'subcategory:fruity/citrus'])
  assert.deepEqual(matchFlavorText('水果、柑橘类、甜橙').map(item => item.id), ['orange'])
  assert.equal(parseBeanCard('名称｜测试豆\n风味｜甜橙\n风味笔记｜蓝莓').flavors, undefined)
})

test('同一生豆的各炉按独立日期和天数计算赏味期', () => {
  const today = new Date('2026-12-11T12:00:00')
  const first = { startDay: 10, endDay: 25 }
  const second = { startDay: 2, endDay: 7 }
  assert.equal(restStageInfo('2026-12-05', today, first).stage, 'resting')
  assert.equal(restStageInfo('2026-12-05', today, second).stage, 'peak')
  assert.deepEqual(peakDates('2026-12-05', first), { start: '2026-12-15', end: '2026-12-30' })
  assert.equal(validPeakWindow({ startDay: 7, endDay: 6 }), false)
  assert.equal(validPeakWindow({ startDay: -1, endDay: 21 }), false)
  assert.equal(validPeakWindow({ startDay: 2.5, endDay: 21 }), false)
})

test('熟豆喝完可归档，剩余生豆或其他炉次尚未喝完时仍保留豆仓', () => {
  const green = { id: 'g', kind: 'green', remainingGrams: 0 } as Bean
  const roasts = [1, 2].map(id => ({ id: `r${id}`, beanId: 'g', completed: true, outGrams: 30 } as RoastBatch))
  const brews = [{ roastBatchId: 'r1', params: { doseGrams: 30 } }] as BrewRecord[]
  assert.equal(roastedStock(roasts[0], brews), 0)
  assert.equal(finishedBean(green, roasts, brews), false)
  brews.push({ roastBatchId: 'r2', params: { doseGrams: 30 } } as BrewRecord)
  assert.equal(finishedBean(green, roasts, brews), true)
  assert.equal(finishedBean({ ...green, remainingGrams: 50 }, roasts, brews), false)
  assert.equal(finishedBean({ ...green, stockPending: true }, roasts, brews), false)
  assert.equal(finishedBean({ ...green, kind: 'purchased_roasted' }, [], []), true)
  assert.equal(finishedBean(green, [], []), false)
})

test('冲煮方案保留一位小数，缩放终点和往返累计水量准确', () => {
  const steps = toBrewSteps([{ action: 'pour', seconds: 10, grams: 30.2, pattern: 'circle', note: '' }, { action: 'pour', seconds: 10, grams: 220.3, pattern: 'circle', note: '' }])
  assert.equal(steps.at(-1)?.toGrams, 250.5)
  assert.deepEqual(fromBrewSteps(steps).map(step => step.grams), [30.2, 220.3])
  const scaled = scaleBrewSteps(BUILTIN_RECIPES.find(recipe => recipe.id === 'v60_pulsed')!, 250.5)
  assert.equal(scaled.at(-1)?.toGrams, 250.5)
  assert.ok(scaled.every(step => Math.abs(step.toGrams * 10 - Math.round(step.toGrams * 10)) < 1e-9))
})

test('发展时长优先取一爆到下豆，无一爆时独立填写，不要求二爆', () => {
  const events: RoastEvent[] = [
    { type: 'charge', atSecond: 0, temperature: 205 },
    { type: 'dryEnd', atSecond: 240, temperature: 158 },
    { type: 'drop', atSecond: 600, temperature: 216 }
  ]
  assert.equal(developmentSeconds(events), undefined)
  assert.equal(developmentSeconds(events, 90), 90)
  assert.equal(computeDTR(events, 600, 90), 15)
  assert.deepEqual(computePhaseRatio(events, 600, 90), { drying: 40, maillard: 45, development: 15 })
  events.splice(2, 0, { type: 'firstCrack', atSecond: 450, temperature: 201 }, { type: 'firstCrackDense', atSecond: 480, temperature: 208 })
  assert.equal(developmentSeconds(events, 90), 150)
  assert.equal(computeDTR(events, 600, 90), 25)
  events.splice(4, 0, { type: 'secondCrack', atSecond: 560, temperature: 220 })
  assert.equal(developmentSeconds(events), 150)
  const parsed = parseArtisanAlog('# First crack dense: 480 208\n# Second crack: 560 220\ntime,bt\n0,205\n600,225')
  assert.ok(parsed.events.some(event => event.type === 'firstCrackDense'))
  assert.ok(parsed.events.some(event => event.type === 'secondCrack'))
})

test('可编辑词库允许分支停在任意一层，识别、命名、颜色和互斥读取同一份资料', () => {
  const categories: FlavorCategory[] = [
    { id: 'nutty_cocoa', label: '坚果与可可', color: '#123456', subcategories: [
      { id: 'wood', label: '木屑', labelEn: 'Wood shavings', descriptors: [] },
      { id: 'nutty', label: '坚果', descriptors: [{ id: 'custom_nut', label: '坚果', description: '温暖的坚果香' }] }
    ] },
    { id: 'fruity', label: '果味方向', color: '#654321', subcategories: [] }
  ]
  validateFlavorCategories(categories)
  const matches = matchFlavorText('木屑、坚果、果味方向', categories)
  assert.deepEqual(matches.map(item => item.id), ['subcategory:nutty_cocoa/wood', 'custom_nut', 'category:fruity'])
  assert.equal(flavorChoiceLabel({ id: 'category:fruity', label: '旧名称', category: 'fruity', level: 'category' }, categories), '果味方向')
  assert.equal(flavorChoiceLabel({ id: 'deleted', label: '历史风味', category: 'removed' }, categories), '历史风味')
  assert.equal(flavorEnglish({ id: 'nutty', label: '坚果', labelEn: 'My nuts' }), 'My nuts')
  assert.equal(mixedFlavorColor(matches, categories), mixFlavorColors(matches.map(item => flavorChoiceColor(item, categories))))
  const duplicate = JSON.parse(JSON.stringify(categories))
  duplicate[0].subcategories[0].descriptors.push({ id: 'custom_nut', label: '重复' })
  assert.throws(() => validateFlavorCategories(duplicate), /重复/)
  assert.throws(() => validateFlavorCategories([]), /至少保留/)
  assert.throws(() => validateFlavorCategories([{ ...categories[0], color: 'red' }]), /颜色/)
})

console.log('\n[6] 离线 App 和网页本地数据')

function localRecords() {
  const db: CoffeeData = { beans: [], brews: [], roasts: [], restEvents: [], equipment: [], uploads: [] }
  let sequence = 0
  const { request } = createCoffeeHandler(db, prefix => prefix + (++sequence))
  const createBean = (kind = 'purchased_roasted') => request<Bean>({ method: 'POST', url: '/beans',
    data: { kind, name: '测试豆', origin: { country: '中国' }, weightGrams: 30.5 } })
  const brew = (beanId: string, doseGrams: number, roastBatchId?: string) =>
    request<BrewRecord>({ method: 'POST', url: '/brews', data: { beanId, roastBatchId, method: 'pour_over_v60',
      params: { doseGrams }, flavor: { overall: 7 } } })
  return { db, request, createBean, brew }
}

test('成品豆创建与改量均检查库存，盘点后更正不重复扣减', () => {
  const { db, request, createBean, brew } = localRecords()
  const { id } = createBean()
  const url = '/beans/' + id
  const first = brew(id, 15.5)
  const edit = (doseGrams: number) => request({ method: 'PATCH', url: '/brews/' + first.id, data: { params: { doseGrams } } })
  assert.throws(() => brew(id, 15.1), /库存不足/)
  assert.throws(() => brew(id, 0), /粉量/)
  assert.throws(() => request({ method: 'PATCH', url, data: { kind: 'green' } }), /不能更改/)
  assert.equal(request<Bean>({ url }).remainingGrams, 15)
  request({ method: 'PATCH', url, data: { remainingGrams: 5 } })
  assert.throws(() => edit(20.6), /库存不足/)
  assert.equal(db.brews[0].params.doseGrams, 15.5)
  edit(20.5)
  assert.equal(request<Bean>({ url }).remainingGrams, 0)
  assert.throws(() => brew(id, 0.1), /库存不足/)
  request({ url: '/brews/' + first.id, method: 'DELETE' })
  assert.equal(request<Bean>({ url }).remainingGrams, 20.5)
})

test('逐炉扣减，跨豆关联、超量更正和重复提交不会破坏库存', () => {
  const { db, request, createBean, brew } = localRecords()
  const { id } = createBean('green')
  const other = createBean('green')
  const roast = (submissionId: string) => request<RoastBatch>({ url: '/roasts', method: 'POST', data: {
    beanId: id, submissionId, greenGrams: 15.2, outGrams: 13.1, totalSeconds: 500,
    events: [{ type: 'drop', atSecond: 500 }], roastDate: '2026-11-01' } })
  const batch = roast('a')
  roast('a')
  roast('b')
  assert.equal(db.roasts.length, 2)
  assert.throws(() => roast('c'), /生豆用量/)
  assert.throws(() => brew(other.id, 1, batch.id), /炉次/)
  brew(id, 13, batch.id)
  brew(id, 0.1, batch.id)
  assert.throws(() => brew(id, 0.1, batch.id), /库存不足/)
  assert.throws(() => request({ url: '/roasts/' + batch.id, method: 'PATCH', data: { outGrams: 13 } }), /已用粉量/)
  assert.throws(() => request({ url: '/beans/' + id, method: 'PATCH', data: { weightGrams: 30 } }), /已使用/)
  request({ url: '/beans/' + id + '/rest-events', method: 'POST', data: { roastBatchId: batch.id, type: 'opened' } })
  assert.throws(() => request({ url: '/roasts/' + batch.id, method: 'DELETE' }), /关联/)
  request({ url: '/beans/' + id, method: 'DELETE' })
  assert.deepEqual([db.beans.length, db.brews.length, db.roasts.length, db.restEvents.length], [1, 0, 0, 0])
  assert.equal(db.beans[0].id, other.id)
})

test('只有养豆记录也锁定类型，历史未记账冲煮不会重复扣减', () => {
  const { db, request, createBean, brew } = localRecords()
  const { id } = createBean()
  const url = '/beans/' + id
  request({ url: url + '/rest-events', method: 'POST', data: { type: 'opened' } })
  assert.equal(request<Bean>({ url }).kindLocked, true)
  assert.throws(() => request({ url, method: 'PATCH', data: { kind: 'green' } }), /不能更改/)
  brew(id, 15)
  delete db.brews[0].stockTracked
  brew(id, 30.5)
  assert.equal(request<Bean>({ url }).remainingGrams, 0)
})

test('共享照片保留至最后一个引用删除，清理跳过近期上传', () => {
  const { request, db, createBean } = localRecords()
  const upload = (name: string) => request<{ objectKey: string }>({ method: 'POST', url: '/uploads',
    data: { filename: 'bean/' + name + '.jpg', dataUri: 'ppcoffe-file:bean/' + name + '.jpg' } }).objectKey
  const shared = upload('1600000000000-shared')
  const replacement = upload('1600000000000-new')
  const bean = '/beans/' + createBean().id
  const cover = (sourceFileKey: string) => request({ method: 'PATCH', url: bean, data: { sourceFileKey } })
  cover(shared)
  const item = request<{ id: string }>({ method: 'POST', url: '/equipment',
    data: { type: 'grinder', name: '磨豆机', imageKey: shared } })
  cover(replacement)
  assert.throws(() => request({ method: 'DELETE', url: '/uploads', params: { objectKey: shared } }), /使用中/)
  request({ method: 'DELETE', url: '/equipment/' + item.id })
  assert.deepEqual(db.uploads.map(u => u.objectKey), [replacement])
  upload('1600000000000-orphan')
  const recent = upload(Date.now() + '-recent')
  assert.deepEqual(request({ method: 'POST', url: '/uploads/cleanup' }), { count: 1 })
  request({ method: 'DELETE', url: bean })
  assert.deepEqual(db.uploads.map(u => u.objectKey), [recent])
})

{
  const { db, createBean, brew } = localRecords()
  const bean = createBean()
  brew(bean.id, 10)
  const read = (backup: unknown) => readBackup({ text: async () => JSON.stringify(backup) } as File)
  const backup = { format: 'ppcoffe-browser-v1', data: db, images: [] }
  const exported = { version: 1, data: db }
  const settings = { theme: 'dark', roasting: true, quickMethods: ['espresso'],
    peakWindows: { defaultWindow: { startDay: 1, endDay: 10 }, beanWindows: { [bean.id]: { startDay: 2, endDay: 7 } } } }
  assert.deepEqual((await read({ ...backup, settings })).settings, settings)
  await assert.rejects(read({ ...backup, settings: { ...settings, peakWindows: {} } }), /偏好/)
  await assert.rejects(read({ ...backup, images: [{ key: 'bean/a.jpg', data: 'data:image/jpeg;base64,' }] }), /照片格式/)
  for (const input of [backup, exported, { ok: true, data: exported }]) {
    const pending = await read(input)
    assert.equal(pending.data.brews[0].beanId, bean.id)
  }
  await assert.rejects(read({ ...backup, data: localRecords().db }), /没有可恢复/)
  await assert.rejects(read({ ...backup, data: { ...db, beans: [bean, bean] } }), /重复/)
  await assert.rejects(read({ ...backup, data: { ...db, beans: [] } }), /所属豆子/)
  await assert.rejects(read({ ...backup, data: { ...db, beans: [{ ...bean, sourceFileKey: 'missing.jpg' }] } }), /缺少关联照片/)
  db.brews[0].roastBatchId = 'missing'
  await assert.rejects(read(backup), /炉次/)
  passed++
  console.log('  ✓ 网页备份兼容两种导出，拦截空备份、重复编号、缺失照片及无效关联')
}

console.log(`\n${passed} 项断言通过\n`)
