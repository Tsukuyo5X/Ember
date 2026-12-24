import type { Theme } from './types'

export interface ThemePreset {
  id: string
  name: string
  theme: Theme
}

const ember: Theme = {
  bg: '#101117',
  chrome: '#17191f',
  elevated: '#24272f',
  text: '#f5f6fa',
  muted: '#a7acbb',
  accent: '#ff784f',
  tabRadius: 12,
}

export const PRESETS: ThemePreset[] = [
  { id: 'ember', name: 'Ember', theme: ember },
  {
    id: 'midnight',
    name: 'Midnight',
    theme: {
      bg: '#0c1018',
      chrome: '#141a26',
      elevated: '#1d2636',
      text: '#e8eef8',
      muted: '#8b9bb5',
      accent: '#7eb6ff',
      tabRadius: 10,
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    theme: {
      bg: '#f3efe4',
      chrome: '#e7e0d0',
      elevated: '#fffaf2',
      text: '#211b14',
      muted: '#6e6458',
      accent: '#d4540a',
      tabRadius: 14,
    },
  },
  {
    id: 'grove',
    name: 'Grove',
    theme: {
      bg: '#0f1613',
      chrome: '#17211c',
      elevated: '#22302a',
      text: '#e7f3ec',
      muted: '#8eaa9a',
      accent: '#3dce7a',
      tabRadius: 8,
    },
  },
  {
    id: 'glacier',
    name: 'Glacier',
    theme: {
      bg: '#eef3f7',
      chrome: '#e1eaf2',
      elevated: '#ffffff',
      text: '#122033',
      muted: '#5d7288',
      accent: '#0b78b6',
      tabRadius: 16,
    },
  },
  {
    id: 'ink',
    name: 'Ink',
    theme: {
      bg: '#090909',
      chrome: '#141414',
      elevated: '#1e1e1e',
      text: '#f4f4f2',
      muted: '#9a9a94',
      accent: '#e8c07a',
      tabRadius: 8,
    },
  },
  {
    id: 'rose',
    name: 'Rose',
    theme: {
      bg: '#160f14',
      chrome: '#241820',
      elevated: '#32222b',
      text: '#fbeff4',
      muted: '#b894a3',
      accent: '#ff6b93',
      tabRadius: 14,
    },
  },
  {
    id: 'dusk',
    name: 'Dusk',
    theme: {
      bg: '#12101c',
      chrome: '#1b1730',
      elevated: '#262244',
      text: '#f3f0ff',
      muted: '#a399c4',
      accent: '#f0b429',
      tabRadius: 12,
    },
  },
]

export const DEFAULT_THEME: Theme = ember

const HEX = /^#[0-9a-fA-F]{6}$/

export function sanitizeTheme(input: unknown): Theme | null {
  if (!input || typeof input !== 'object') return null
  const value = input as Partial<Theme>
  const colors = [value.bg, value.chrome, value.elevated, value.text, value.muted, value.accent]
  if (!colors.every((color) => typeof color === 'string' && HEX.test(color))) return null
  if (typeof value.tabRadius !== 'number' || !Number.isFinite(value.tabRadius)) return null
  return {
    bg: value.bg!,
    chrome: value.chrome!,
    elevated: value.elevated!,
    text: value.text!,
    muted: value.muted!,
    accent: value.accent!,
    tabRadius: Math.max(0, Math.min(999, Math.round(value.tabRadius))),
  }
}

function relativeLuminance(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16)
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

export function isLight(hex: string): boolean {
  return relativeLuminance(hex) > 0.45
}

export function foregroundOn(hex: string): string {
  return relativeLuminance(hex) > 0.179 ? '#000000' : '#ffffff'
}

export function themesMatch(a: Theme, b: Theme): boolean {
  return (
    a.bg === b.bg &&
    a.chrome === b.chrome &&
    a.elevated === b.elevated &&
    a.text === b.text &&
    a.muted === b.muted &&
    a.accent === b.accent &&
    a.tabRadius === b.tabRadius
  )
}
