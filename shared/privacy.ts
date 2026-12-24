import type { Timeframe } from './types'

const WINDOWS: Record<Exclude<Timeframe, 'all'>, number> = {
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '2h': 2 * 60 * 60_000,
  '24h': 24 * 60 * 60_000,
}

export function isTimeframe(value: unknown): value is Timeframe {
  return value === '15m' || value === '1h' || value === '2h' || value === '24h' || value === 'all'
}

/** Cutoff for recorded visits, cookie changes and recently closed tabs, in epoch milliseconds. */
export function timeframeToSince(timeframe: Timeframe, now: number): number {
  if (timeframe === 'all') return 0
  return now - WINDOWS[timeframe]
}
