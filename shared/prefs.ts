import { pageHost } from './address'
import type { Preferences, SearchEngineId, Shortcut, TextSize } from './types'

export const MAX_TABS = 24

export const SEARCH_ENGINES: Array<{ id: SearchEngineId; name: string; template: string }> = [
  { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=' },
  { id: 'brave', name: 'Brave Search', template: 'https://search.brave.com/search?q=' },
  { id: 'startpage', name: 'Startpage', template: 'https://www.startpage.com/sp/search?query=' },
  { id: 'mojeek', name: 'Mojeek', template: 'https://www.mojeek.com/search?q=' },
  { id: 'wikipedia', name: 'Wikipedia', template: 'https://en.wikipedia.org/w/index.php?search=' },
]

export const TEXT_SIZES: Array<{ id: TextSize; label: string }> = [
  { id: 'small', label: 'Small' },
  { id: 'default', label: 'Default' },
  { id: 'large', label: 'Large' },
]

const DEFAULT_SHORTCUTS: Shortcut[] = [
  { label: 'DuckDuckGo', url: 'https://duckduckgo.com/' },
  { label: 'Wikipedia', url: 'https://www.wikipedia.org/' },
  { label: 'MDN', url: 'https://developer.mozilla.org/' },
]

export const DEFAULT_PREFS: Preferences = {
  search: 'duckduckgo',
  httpsOnly: true,
  density: 'comfortable',
  textSize: 'default',
  wallpaper: 'dusk',
  bookmarkBar: true,
  restoreSession: false,
  shortcuts: DEFAULT_SHORTCUTS,
}

export function searchTemplate(id: SearchEngineId): string {
  return SEARCH_ENGINES.find((engine) => engine.id === id)?.template ?? SEARCH_ENGINES[0].template
}

export function searchName(id: SearchEngineId): string {
  return SEARCH_ENGINES.find((engine) => engine.id === id)?.name ?? SEARCH_ENGINES[0].name
}

function shortcutUrl(input: string): string | null {
  const value = input.trim()
  if (!value || value.length > 2000) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    // Chromium can escape spaces in hostnames that the main process rejects.
    if (!url.hostname || url.hostname.includes('%')) return null
    return url.toString()
  } catch {
    return null
  }
}

export function sanitizeShortcuts(input: unknown): Shortcut[] {
  if (!Array.isArray(input)) return DEFAULT_SHORTCUTS.map((item) => ({ ...item }))
  const shortcuts: Shortcut[] = []
  for (const item of input) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Partial<Shortcut>
    if (typeof raw.url !== 'string') continue
    const url = shortcutUrl(raw.url)
    if (!url) continue
    const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 32) : ''
    shortcuts.push({ label: label || pageHost(url), url })
    if (shortcuts.length >= 8) break
  }
  return shortcuts
}

export function sanitizePrefs(input: unknown): Preferences {
  const value = input && typeof input === 'object' ? (input as Partial<Preferences>) : {}
  const search = SEARCH_ENGINES.some((engine) => engine.id === value.search)
    ? (value.search as SearchEngineId)
    : DEFAULT_PREFS.search
  return {
    search,
    httpsOnly: typeof value.httpsOnly === 'boolean' ? value.httpsOnly : true,
    density: value.density === 'compact' ? 'compact' : 'comfortable',
    textSize: value.textSize === 'small' || value.textSize === 'large' ? value.textSize : 'default',
    wallpaper: value.wallpaper === 'plain' ? 'plain' : 'dusk',
    bookmarkBar: typeof value.bookmarkBar === 'boolean' ? value.bookmarkBar : true,
    restoreSession: value.restoreSession === true,
    shortcuts: sanitizeShortcuts(value.shortcuts),
  }
}
