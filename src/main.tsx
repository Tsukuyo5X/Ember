import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { sanitizePrefs } from '../shared/prefs'
import { DEFAULT_THEME, sanitizeTheme } from '../shared/theme'
import { App } from './App'
import { MiniWindow } from './music/MiniWindow'
import { applyChrome, applyTheme } from './theme'
import './index.css'

const initialTheme = sanitizeTheme(window.ember?.getThemeSync()) ?? DEFAULT_THEME
const initialPrefs = sanitizePrefs(window.ember?.getPrefsSync())
applyTheme(initialTheme)
applyChrome(initialPrefs)

const mini = window.location.hash === '#mini'
if (mini) document.documentElement.dataset.mini = 'true'

createRoot(document.getElementById('root')!).render(
  <StrictMode>{mini ? <MiniWindow /> : <App initialTheme={initialTheme} initialPrefs={initialPrefs} />}</StrictMode>,
)
