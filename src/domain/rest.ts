import type { RestStage, RestStageInfo } from './types'

export interface PeakWindow {
  startDay: number
  endDay: number
}

export const DEFAULT_PEAK_WINDOW: PeakWindow = { startDay: 7, endDay: 21 }

export function validPeakWindow(value: unknown): value is PeakWindow {
  const window = value as PeakWindow | null | undefined
  return !!window && Number.isSafeInteger(window.startDay) && Number.isSafeInteger(window.endDay)
    && window.startDay >= 0 && window.endDay >= window.startDay
}

export const REST_STAGE_LABELS: Record<RestStage, string> = {
  resting: '养豆期',
  peak: '赏味期',
  fading: '风味衰减',
  unknown: '烘焙日期未知'
}

export function calendarDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return [date.getFullYear(), month, day].join('-')
}

function toDate(value?: string | null): Date | null {
  const text = value?.trim()
  if (!text) return null
  const parsed = new Date(text.length === 10 ? text + 'T00:00:00' : text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function dayIndex(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

export function peakDates(roastDate: string | null | undefined, window: PeakWindow) {
  const roast = toDate(roastDate)
  if (!roast) return undefined
  const offset = (days: number) => {
    const date = new Date(roast)
    date.setDate(date.getDate() + days)
    return Number.isNaN(date.getTime()) ? '' : calendarDate(date)
  }
  const start = offset(window.startDay)
  const end = offset(window.endDay)
  return start && end ? { start, end } : undefined
}

/** 烘焙当天为第 0 天，按本地日历日期计算。 */
export function restStageInfo(
  roastDate?: string | null,
  today = new Date(),
  window = DEFAULT_PEAK_WINDOW
): RestStageInfo {
  const start = toDate(roastDate)
  const days = start ? dayIndex(today) - dayIndex(start) : undefined
  const stage = days == null ? 'unknown'
    : days < window.startDay ? 'resting'
      : days <= window.endDay ? 'peak' : 'fading'
  return { stage, label: REST_STAGE_LABELS[stage], days, roastDate: start ? calendarDate(start) : undefined }
}

export function restStage(roastDate?: string | null, today?: Date): RestStage {
  return restStageInfo(roastDate, today).stage
}
