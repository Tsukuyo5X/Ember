import type { EqPresetId, EqProfile, Equalizer } from './types'

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const
export const EQ_MAX_GAIN = 12
export const EQ_Q = 1.1

export const EQ_PRESETS: Array<{ id: EqPresetId; label: string; bands: number[] }> = [
  { id: 'flat', label: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', label: 'Bass boost', bands: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  { id: 'treble', label: 'Treble boost', bands: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6] },
  { id: 'vocal', label: 'Vocal', bands: [-2, -2, -1, 0, 2, 4, 4, 2, 0, -1] },
  { id: 'speech', label: 'Podcast', bands: [-5, -4, -2, 1, 3, 4, 3, 1, -1, -3] },
  { id: 'rock', label: 'Rock', bands: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4] },
  { id: 'electronic', label: 'Electronic', bands: [5, 4, 1, 0, -2, 1, 0, 2, 4, 5] },
  { id: 'acoustic', label: 'Acoustic', bands: [3, 3, 2, 1, 1, 1, 2, 2, 2, 1] },
  { id: 'night', label: 'Night', bands: [-6, -4, -2, 0, 0, 0, 0, 0, -1, -2] },
]

export const DEFAULT_EQ: Equalizer = {
  enabled: false,
  preset: 'flat',
  preamp: 0,
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
}

function clampGain(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.round(Math.max(-EQ_MAX_GAIN, Math.min(EQ_MAX_GAIN, value)) * 2) / 2
}

export function presetPreamp(bands: number[]): number {
  const peak = Math.max(0, ...bands)
  return clampGain(-Math.round(peak / 2))
}

export function presetEq(id: EqPresetId, enabled: boolean): Equalizer {
  const preset = EQ_PRESETS.find((item) => item.id === id) ?? EQ_PRESETS[0]
  return { enabled, preset: preset.id, preamp: presetPreamp(preset.bands), bands: [...preset.bands] }
}

export function sanitizeEq(input: unknown): Equalizer {
  if (!input || typeof input !== 'object') return { ...DEFAULT_EQ, bands: [...DEFAULT_EQ.bands] }
  const raw = input as Partial<Equalizer>
  const bands = EQ_FREQUENCIES.map((_frequency, index) => clampGain(Array.isArray(raw.bands) ? raw.bands[index] : 0))
  const preset =
    raw.preset === 'custom' || EQ_PRESETS.some((item) => item.id === raw.preset) ? (raw.preset as Equalizer['preset']) : 'custom'
  return { enabled: raw.enabled === true, preset, preamp: clampGain(raw.preamp), bands }
}

export function sanitizeProfiles(raw: unknown): EqProfile[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 32).filter(p => typeof p?.name === 'string' && p.name.trim())
    .map(p => ({ name: p.name.trim().slice(0, 40), eq: sanitizeEq(p.eq) }))
}

export function frequencyLabel(frequency: number): string {
  return frequency >= 1000 ? `${frequency / 1000}k` : String(frequency)
}

export function gainLabel(gain: number): string {
  if (gain === 0) return '0'
  return `${gain > 0 ? '+' : ''}${gain}`
}
