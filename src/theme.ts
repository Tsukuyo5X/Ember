import { foregroundOn, isLight } from '../shared/theme'
import type { Preferences, Theme } from '../shared/types'

export function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.style.setProperty('--bg', theme.bg)
  root.style.setProperty('--chrome', theme.chrome)
  root.style.setProperty('--elevated', theme.elevated)
  root.style.setProperty('--text', theme.text)
  root.style.setProperty('--muted', theme.muted)
  root.style.setProperty('--accent', theme.accent)
  root.style.setProperty('--on-accent', foregroundOn(theme.accent))
  root.style.setProperty('--tab-radius', `${theme.tabRadius}px`)
  root.style.colorScheme = isLight(theme.bg) ? 'light' : 'dark'
}

export function applyChrome(prefs: Pick<Preferences, 'density' | 'textSize'>) {
  const root = document.documentElement
  root.dataset.density = prefs.density
  root.dataset.size = prefs.textSize
}
