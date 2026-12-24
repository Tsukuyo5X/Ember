import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { sanitizePrefs } from '../shared/prefs'
import { DEFAULT_THEME, sanitizeTheme } from '../shared/theme'
import { App } from './App'
import { applyChrome, applyTheme } from './theme'
import './index.css'

const initialTheme = sanitizeTheme(window.ember?.getThemeSync()) ?? DEFAULT_THEME
const initialPrefs = sanitizePrefs(window.ember?.getPrefsSync())
applyTheme(initialTheme)
applyChrome(initialPrefs)

createRoot(document.getElementById('root')!).render(
  <StrictMode><App initialTheme={initialTheme} initialPrefs={initialPrefs} /></StrictMode>,
)
