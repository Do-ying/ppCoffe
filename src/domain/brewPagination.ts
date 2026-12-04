import type { BrewRecord } from './types'

export interface BrewPage {
  items: BrewRecord[]
  pagination?: { nextCursor?: string | null; hasMore?: boolean; limit?: number }
}

type BrewOrderKey = Pick<BrewRecord, 'brewDate' | 'id'>

function newestFirst(a: BrewOrderKey, b: BrewOrderKey) {
  return (Date.parse(b.brewDate) || 0) - (Date.parse(a.brewDate) || 0) || b.id.localeCompare(a.id)
}

export function paginateBrews(items: BrewRecord[], limit?: unknown, cursor?: unknown): BrewPage {
  const pageSize = Number(limit)
  if (!Number.isInteger(pageSize) || pageSize < 1) return { items }

  let rows = [...items].sort(newestFirst)
  if (typeof cursor === 'string' && cursor.includes('|')) {
    const [brewDate, id] = cursor.split('|', 2)
    rows = rows.filter(row => newestFirst(row, { brewDate, id }) > 0)
  }
  const page = rows.slice(0, pageSize)
  const last = page[page.length - 1]
  const hasMore = rows.length > pageSize
  return {
    items: page,
    pagination: { limit: pageSize, hasMore, nextCursor: hasMore ? `${last.brewDate}|${last.id}` : null }
  }
}
