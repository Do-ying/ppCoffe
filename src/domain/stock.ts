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

export function roastedStock(roast: RoastBatch, brews: BrewRecord[]) {
  const used = brews.reduce((grams, brew) => brew.roastBatchId === roast.id ? grams + doseGrams(brew) : grams, 0)
  return remaining(roast.outGrams, used)
}
