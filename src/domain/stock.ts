import type { Bean, BrewRecord, RoastBatch } from './types'

function doseGrams(brew: BrewRecord) {
  const grams = brew.params?.doseGrams
  return Number.isFinite(grams) && grams > 0 ? grams : 0
}
const remaining = (grams: number, used: number) => Math.max(0, Number((grams - used).toFixed(2)))

export function purchasedGramsUsed(beanId: string, brews: BrewRecord[]) {
  return brews.reduce((grams, brew) => brew.beanId === beanId && brew.stockTracked ? grams + doseGrams(brew) : grams, 0)
}

export function purchasedStock(bean: Bean, brews: BrewRecord[]) {
  return remaining(bean.stockBaseGrams ?? bean.remainingGrams ?? bean.weightGrams ?? 0, purchasedGramsUsed(bean.id, brews))
}

export function roastedGramsUsed(roastId: string, brews: BrewRecord[]) {
  return brews.reduce((grams, brew) => brew.roastBatchId === roastId ? grams + doseGrams(brew) : grams, 0)
}

export function roastedStock(roast: RoastBatch, brews: BrewRecord[]) {
  return remaining(roast.outGrams, roastedGramsUsed(roast.id, brews))
}

/** 生豆只有原料和所有炉次都用完才归档，记录始终保留。 */
export function finishedBean(bean: Bean, roasts: RoastBatch[], brews: BrewRecord[]) {
  if (bean.stockPending || bean.remainingGrams == null || bean.remainingGrams > 0) return false
  if (bean.kind === 'purchased_roasted') return true
  const batches = roasts.filter(roast => roast.beanId === bean.id)
  return bean.kind === 'green' && batches.length > 0
    && batches.every(roast => roast.completed === true && roastedStock(roast, brews) === 0)
}
