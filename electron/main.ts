import {
  app,
  BrowserView,
  BrowserWindow,
  dialog,
  Menu,
  clipboard,
  ipcMain,
  screen,
  session,
  shell,
} from 'electron'
import type {
  ContextMenuParams,
  DownloadItem,
  IpcMainEvent,
  IpcMainInvokeEvent,
  MenuItemConstructorOptions,
  WebContents,
} from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isSafeExternal, isWebUrl, pageHost, resolveAddress, upgradeHttps } from '../shared/address'
import { matchTracker, parseDomainList } from '../shared/blocklist'
import { DEFAULT_EQ, sanitizeEq, sanitizeProfiles } from '../shared/eq'
import { DEFAULT_PREFS, MAX_TABS, sanitizePrefs, searchTemplate } from '../shared/prefs'
import { isTimeframe, timeframeToSince } from '../shared/privacy'
import { DEFAULT_THEME, sanitizeTheme } from '../shared/theme'
import type {
  Bookmark,
  BrowserState,
  ChromeInsets,
  DownloadState,
  Equalizer,
  FireResult,
  HistoryItem,
  Preferences,
  Suggestion,
  TabState,
  Theme,
  Timeframe,
} from '../shared/types'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const DENIED_PERMISSIONS = new Set<string>([
  'geolocation',
  'notifications',
  'media',
  'mediaKeySystem',
  'midi',
  'midiSysex',
  'idle-detection',
  'display-capture',
  'clipboard-read',
  'serial',
  'usb',
  'hid',
  'bluetooth-scan',
])
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
const STORAGE_TYPES = [
  'cookies',
  'filesystem',
  'indexdb',
  'localstorage',
  'shadercache',
  'serviceworkers',
  'cachestorage',
] as const
const DATA_TYPES = [
  'backgroundFetch',
  'cache',
  'cookies',
  'fileSystems',
  'indexedDB',
  'localStorage',
  'serviceWorkers',
  'webSQL',
] as const

interface Tab {
  id: string
  title: string
  url: string
  favicon: string | null
  isNewTab: boolean
  loading: boolean
  pinned: boolean
  muted: boolean
  audible: boolean
  mediaPlaying: boolean
  error: string | null
  fullscreen: boolean
  view: BrowserView | null
}

interface ClosedTab {
  closedAt: number
  url: string
  pinned: boolean
}

interface SavedWindow {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

interface SessionTab {
  active: boolean
  muted: boolean
  title: string
  url: string
  pinned: boolean
}

interface CookieMark {
  domain: string
  path: string
  name: string
  secure: boolean
  timestamp: number
}

interface DownloadRecord {
  id: string
  filename: string
  path: string
  received: number
  total: number
  state: DownloadState['state']
  item: DownloadItem | null
}

interface KeyInput {
  key: string
  code: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

const tabs: Tab[] = []
const closedTabs: ClosedTab[] = []
const downloads: DownloadRecord[] = []
let activeTabId: string | null = null
let mainWindow: BrowserWindow | null = null
let insets: ChromeInsets = { top: 180, right: 0, bottom: 0, left: 0 }
let theme: Theme = DEFAULT_THEME
let prefs: Preferences = DEFAULT_PREFS
let equalizer: Equalizer = DEFAULT_EQ
let equalizerTimer: NodeJS.Timeout | null = null
let extraDomains: string[] = []
let history: HistoryItem[] = []
let bookmarks: Bookmark[] = []
let blockedCount = 0
const recentBlocks: string[] = []
let blockEmitTimer: NodeJS.Timeout | null = null
let historyTimer: NodeJS.Timeout | null = null
let cookieTimer: NodeJS.Timeout | null = null
let sessionTimer: NodeJS.Timeout | null = null
let downloadTimer: NodeJS.Timeout | null = null
const cookieMarks = new Map<string, CookieMark>()

app.setName('Ember')
if (process.platform === 'win32') app.setAppUserModelId('com.ember.browser')

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('context-menu', (_menuEvent, params) => {
    showContextMenu(contents, params)
  })
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return
    if (contents.getURL().startsWith('devtools://')) return
    handleShortcut(event, input)
  })
})

function urlFromArgs(argv: string[]): string | undefined {
  return argv.find((arg) => /^https?:\/\//i.test(arg))
}

let pendingOpen: string | undefined

const primaryInstance = app.requestSingleInstanceLock()
if (!primaryInstance) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const opened = urlFromArgs(argv)
    if (!mainWindow || mainWindow.isDestroyed()) {
      if (opened) pendingOpen = opened
      return
    }
    if (opened) createTab(opened)
    focusShell()
  })

  void app.whenReady().then(() => {
    loadPersisted()
    installNetworkControls()
    watchCookies()
    watchDownloads()
    registerIpc()
    installMenu()
    createWindow()
    openInitialTabs()
    const opened = urlFromArgs(process.argv) ?? pendingOpen
    pendingOpen = undefined
    if (opened) createTab(opened)
  })
}

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
    if (tabs.length === 0) createTab()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (!primaryInstance) return
  flushHistory()
  flushCookieMarks()
  flushSession()
  flushEqualizer()
})

function userFile(name: string): string {
  return path.join(app.getPath('userData'), name)
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
  } catch {
    return null
  }
}

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  fs.writeFileSync(temporary, JSON.stringify(value))
  fs.renameSync(temporary, file)
}

function loadPersisted() {
  theme = sanitizeTheme(readJson(userFile('theme.json'))) ?? DEFAULT_THEME
  prefs = sanitizePrefs(readJson(userFile('prefs.json')))
  if (!prefs.restoreSession) flushSession()
  equalizer = sanitizeEq(readJson(userFile('equalizer.json')))
  const storedDomains = readJson(userFile('blocklist.json'))
  extraDomains = parseDomainList(Array.isArray(storedDomains) ? storedDomains.join('\n') : '')
  history = readHistory(readJson(userFile('history.json')))
  bookmarks = readBookmarks(readJson(userFile('bookmarks.json')))
  const storedCookies = readJson(userFile('cookies.json'))
  if (!Array.isArray(storedCookies)) return
  for (const item of storedCookies) {
    if (!item || typeof item !== 'object') continue
    const mark = item as Partial<CookieMark>
    if (typeof mark.domain !== 'string' || typeof mark.name !== 'string') continue
    if (typeof mark.timestamp !== 'number' || !Number.isFinite(mark.timestamp)) continue
    const record: CookieMark = {
      domain: mark.domain,
      path: typeof mark.path === 'string' && mark.path ? mark.path : '/',
      name: mark.name,
      secure: mark.secure === true,
      timestamp: mark.timestamp,
    }
    cookieMarks.set(cookieKey(record), record)
  }
}

function readHistory(value: unknown): HistoryItem[] {
  if (!Array.isArray(value)) return []
  const items: HistoryItem[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Partial<HistoryItem>
    if (typeof entry.url !== 'string' || !isWebUrl(entry.url)) continue
    if (typeof entry.timestamp !== 'number' || !Number.isFinite(entry.timestamp)) continue
    items.push({
      url: entry.url,
      title: typeof entry.title === 'string' && entry.title ? entry.title : entry.url,
      timestamp: entry.timestamp,
    })
  }
  if (items.length > 2000) items.splice(0, items.length - 2000)
  return items
}

function readBookmarks(value: unknown): Bookmark[] {
  if (!Array.isArray(value)) return []
  const items: Bookmark[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Partial<Bookmark>
    if (typeof entry.id !== 'string' || typeof entry.url !== 'string' || !isWebUrl(entry.url)) continue
    items.push({
      id: entry.id,
      url: entry.url,
      title: typeof entry.title === 'string' && entry.title ? entry.title.slice(0, 180) : pageHost(entry.url),
      created: typeof entry.created === 'number' && Number.isFinite(entry.created) ? entry.created : Date.now(),
    })
    if (items.length >= 200) break
  }
  return items
}

function readSession(): SessionTab[] {
  const raw = readJson(userFile('session.json'))
  if (!raw || typeof raw !== 'object') return []
  const stored = (raw as { tabs?: unknown }).tabs
  if (!Array.isArray(stored)) return []
  const items: SessionTab[] = []
  for (const item of stored) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Partial<SessionTab>
    if (typeof entry.url !== 'string' || !isWebUrl(entry.url)) continue
    items.push({
      url: entry.url, pinned: entry.pinned === true, muted: entry.muted === true,
      active: entry.active === true,
      title: typeof entry.title === 'string' && entry.title ? entry.title.slice(0, 250) : pageHost(entry.url),
    })
    if (items.length >= MAX_TABS) break
  }
  return items
}

function scheduleHistoryWrite() {
  if (historyTimer) return
  historyTimer = setTimeout(() => {
    historyTimer = null
    writeJson(userFile('history.json'), history)
  }, 400)
}

function flushHistory() {
  if (historyTimer) {
    clearTimeout(historyTimer)
    historyTimer = null
  }
  try {
    writeJson(userFile('history.json'), history)
  } catch (error) {
    console.error('Failed to save history', error)
  }
}

function scheduleSession() {
  if (!prefs.restoreSession || sessionTimer) return
  sessionTimer = setTimeout(() => {
    sessionTimer = null
    flushSession()
  }, 400)
}

function flushSession() {
  if (sessionTimer) {
    clearTimeout(sessionTimer)
    sessionTimer = null
  }
  try {
    if (!prefs.restoreSession) {
      fs.rmSync(userFile('session.json'), { force: true })
      fs.rmSync(userFile('session.json.tmp'), { force: true })
      return
    }
    writeJson(userFile('session.json'), {
      tabs: tabs
        .filter((tab) => !tab.isNewTab && isWebUrl(tab.url))
        .map(({ id, url, title, pinned, muted }) => ({
          url, title: title.slice(0, 250), pinned, muted, active: id === activeTabId,
        })),
    })
  } catch (error) {
    console.error('Failed to save session', error)
  }
}

function rememberVisit(url: string, title: string) {
  if (!isWebUrl(url)) return
  const now = Date.now()
  const last = history[history.length - 1]
  if (last && last.url === url && now - last.timestamp < 30 * 60_000) {
    last.timestamp = now
    if (title && title !== 'Loading') last.title = title
  } else {
    history.push({ url, title: title && title !== 'Loading' ? title : url, timestamp: now })
    if (history.length > 2000) history.splice(0, history.length - 2000)
  }
  scheduleHistoryWrite()
}

function rememberTitle(url: string, title: string) {
  if (!title || title === 'Loading') return
  const last = history[history.length - 1]
  if (last && last.url === url && last.title !== title) {
    last.title = title
    scheduleHistoryWrite()
  }
  const mark = bookmarks.find((item) => item.url === url)
  if (!mark || mark.title === title) return
  const placeholder = mark.title === pageHost(url) || mark.title === url || mark.title === 'Loading'
  if (!placeholder) return
  mark.title = title
  writeJson(userFile('bookmarks.json'), bookmarks)
  publishBookmarks()
}

function removeHistory(url: string) {
  if (!isWebUrl(url)) return
  const next = history.filter((item) => item.url !== url)
  if (next.length === history.length) return
  history = next
  flushHistory()
  emitNow()
}

function queryHistory(query: string, limit: number): HistoryItem[] {
  const needle = query.trim().toLowerCase()
  const out: HistoryItem[] = []
  const seen = new Set<string>()
  for (let index = history.length - 1; index >= 0 && out.length < limit; index -= 1) {
    const item = history[index]
    if (!item || seen.has(item.url)) continue
    if (needle && !item.title.toLowerCase().includes(needle) && !item.url.toLowerCase().includes(needle)) continue
    seen.add(item.url)
    out.push(item)
  }
  return out
}

function suggest(query: string): Suggestion[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const out: Suggestion[] = []
  for (const item of bookmarks) {
    if (!item.title.toLowerCase().includes(needle) && !item.url.toLowerCase().includes(needle)) continue
    out.push({ kind: 'bookmark', title: item.title, url: item.url, detail: pageHost(item.url) })
    if (out.length >= 4) break
  }
  const seen = new Set(out.map((item) => item.url))
  for (let index = history.length - 1; index >= 0 && out.length < 6; index -= 1) {
    const item = history[index]
    if (!item || seen.has(item.url)) continue
    if (!item.title.toLowerCase().includes(needle) && !item.url.toLowerCase().includes(needle)) continue
    seen.add(item.url)
    out.push({ kind: 'history', title: item.title, url: item.url, detail: pageHost(item.url) })
  }
  return out
}

function toggleBookmarkUrl(url: string, title: string): boolean {
  if (!isWebUrl(url)) return false
  const existing = bookmarks.findIndex((item) => item.url === url)
  if (existing !== -1) bookmarks.splice(existing, 1)
  else {
    if (bookmarks.length >= 200) bookmarks.shift()
    bookmarks.push({
      id: crypto.randomUUID(),
      url,
      title: title && title !== 'Loading' ? title.slice(0, 180) : pageHost(url),
      created: Date.now(),
    })
  }
  writeJson(userFile('bookmarks.json'), bookmarks)
  publishBookmarks()
  return bookmarks.some((item) => item.url === url)
}

function toggleBookmark(): boolean {
  const tab = activeTab()
  if (!tab || tab.isNewTab || !isWebUrl(tab.url)) return false
  return toggleBookmarkUrl(tab.url, tab.title)
}

function removeBookmark(id: string) {
  const next = bookmarks.filter((item) => item.id !== id)
  if (next.length === bookmarks.length) return
  bookmarks = next
  writeJson(userFile('bookmarks.json'), bookmarks)
  publishBookmarks()
}

// Only the trusted shell can request a one-use audio stream for an audible tab.
const pendingAudio = new WeakMap<WebContents, number>()

function installNetworkControls() {
  const filter = { urls: ['*://*/*'] }
  session.defaultSession.webRequest.onBeforeRequest(filter, (details, callback) => {
    const host = matchTracker(details.url, extraDomains)
    if (!host) {
      callback({ cancel: false })
      return
    }
    noteBlock(host)
    callback({ cancel: true })
  })

  session.defaultSession.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
    const headers = details.requestHeaders
    headers['Sec-GPC'] = '1'
    headers.DNT = '1'
    callback({ requestHeaders: headers })
  })

  session.defaultSession.webRequest.onHeadersReceived(filter, (details, callback) => {
    if (!isAppUrl(details.url)) {
      callback({})
      return
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [appContentSecurityPolicy()],
      },
    })
  })

  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (permission === 'display-capture') {
      const grant = pendingAudio.get(contents)
      const origin = mainWindow?.webContents.getURL()
      const allowed = !!grant && grant > Date.now() && equalizer.enabled &&
        'mediaTypes' in details && !!origin && isAppUrl(origin) && details.securityOrigin === (origin.startsWith('file:') ? 'file:///' : new URL(origin).origin) &&
        details.isMainFrame && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio'
      if (allowed) pendingAudio.delete(contents)
      callback(allowed)
      return
    }
    callback(!DENIED_PERMISSIONS.has(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => !DENIED_PERMISSIONS.has(permission))
}

function isAppUrl(url: string): boolean {
  const devUrl = !app.isPackaged && process.env.VITE_DEV_SERVER_URL
  const expected = devUrl || pathToFileURL(path.join(dirname, '../dist/index.html')).href
  return url.split('#')[0] === expected
}

function appContentSecurityPolicy(): string {
  const dev = !app.isPackaged
  const script = dev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'"
  const connect = dev
    ? `connect-src 'self' ws://127.0.0.1:* http://127.0.0.1:* ws://localhost:* http://localhost:*`
    : `connect-src 'self'`
  return [
    "default-src 'self'",
    "frame-src 'none'",
    script,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https: http:`,
    `media-src 'self' blob:`,
    "font-src 'self' data:",
    connect,
  ].join('; ')
}

function noteBlock(host: string) {
  blockedCount += 1
  const existing = recentBlocks.indexOf(host)
  if (existing !== -1) recentBlocks.splice(existing, 1)
  recentBlocks.unshift(host)
  if (recentBlocks.length > 8) recentBlocks.pop()
  if (blockEmitTimer) return
  blockEmitTimer = setTimeout(() => {
    blockEmitTimer = null
    emitNow()
  }, 200)
}

function activeTab(): Tab | null {
  return tabs.find((tab) => tab.id === activeTabId) ?? null
}

function activePage(): WebContents | null {
  const tab = activeTab()
  if (!tab || tab.isNewTab) return null
  const contents = tab.view?.webContents
  if (!contents || contents.isDestroyed()) return null
  return contents
}

function snapshot(): BrowserState {
  const contents = activePage()
  const zoom = contents ? contents.getZoomFactor() : 1
  const tab = activeTab()
  return {
    tabs: tabs.map((item) => tabState(item)),
    activeTabId,
    blockedCount,
    recentBlocks: [...recentBlocks],
    historyCount: history.length,
    downloads: downloads.map((item) => ({
      id: item.id,
      filename: item.filename,
      received: item.received,
      total: item.total,
      state: item.state,
      path: item.path,
    })),
    bookmarked: !!tab && !tab.isNewTab && isWebUrl(tab.url) && bookmarks.some((item) => item.url === tab.url),
    zoom: Number.isFinite(zoom) ? zoom : 1,
  }
}

function tabState(tab: Tab): TabState {
  const contents = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null
  const showingPage = !!contents && !tab.isNewTab && !tab.error
  return {
    id: tab.id,
    title: tab.isNewTab ? 'New Tab' : tab.title || 'Loading',
    url: tab.isNewTab ? '' : tab.url,
    loading: showingPage ? tab.loading : false,
    canGoBack: !!contents && (tab.isNewTab || contents.navigationHistory.canGoBack()),
    canGoForward: showingPage ? contents.navigationHistory.canGoForward() : false,
    favicon: tab.isNewTab ? null : tab.favicon,
    sleeping: !tab.isNewTab && !contents && !tab.error,
    canSleep: canSleep(tab),
    isNewTab: tab.isNewTab,
    pinned: tab.pinned,
    muted: tab.muted,
    audible: tab.audible,
    mediaPlaying: tab.mediaPlaying,
    error: tab.isNewTab ? null : tab.error,
  }
}

function shellSend(channel: string, payload?: unknown) {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (payload === undefined) mainWindow.webContents.send(channel)
  else mainWindow.webContents.send(channel, payload)
}

let emitQueued = false

function emitNow() {
  if (emitQueued || !mainWindow || mainWindow.isDestroyed()) return
  emitQueued = true
  setImmediate(() => {
    emitQueued = false
    if (!mainWindow || mainWindow.isDestroyed()) return
    const tab = activeTab()
    const title = tab && !tab.isNewTab && tab.title ? `${tab.title} - Ember` : 'Ember'
    mainWindow.setTitle(title)
    mainWindow.webContents.send('browser:state', snapshot())
  })
}

function publishBookmarks() {
  shellSend('library:bookmarks', bookmarks.map((item) => ({ ...item })))
  emitNow()
}

function layout() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const tab = activeTab()
  if (!tab?.view || tab.isNewTab || tab.error || tab.view.webContents.isDestroyed()) return
  const [width, height] = mainWindow.getContentSize()
  if (tab.fullscreen) {
    tab.view.setBounds({ x: 0, y: 0, width: Math.max(0, width), height: Math.max(0, height) })
    return
  }
  tab.view.setBounds({
    x: insets.left,
    y: insets.top,
    width: Math.max(0, width - insets.left - insets.right),
    height: Math.max(0, height - insets.top - insets.bottom),
  })
}

function showActive() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const active = activeTab()
  if (active && !active.isNewTab && !active.view && !active.error) {
    void loadInTab(active, active.url)
    return
  }
  const views = mainWindow.getBrowserViews()
  for (const tab of tabs) {
    if (!tab.view || tab.view.webContents.isDestroyed()) continue
    const visible = !!active && tab.id === active.id && !active.isNewTab && !active.error
    const attached = views.includes(tab.view)
    if (visible && !attached) mainWindow.addBrowserView(tab.view)
    if (!visible && attached) mainWindow.removeBrowserView(tab.view)
  }
  layout()
}

function releaseContents(contents: WebContents) {
  if (contents.isDestroyed()) return
  const withDestroy = contents as WebContents & { destroy?: () => void }
  if (typeof withDestroy.destroy === 'function') withDestroy.destroy()
  else contents.close()
}

function destroyView(tab: Tab) {
  const view = tab.view
  tab.view = null
  tab.mediaPlaying = false
  tab.audible = false
  if (!view) return
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(view)) {
    mainWindow.removeBrowserView(view)
  }
  releaseContents(view.webContents)
}

function canSleep(tab: Tab) {
  return tab.id !== activeTabId && !!tab.view && !tab.isNewTab && !tab.pinned && !tab.loading &&
    !tab.audible && !tab.error && !tab.fullscreen && isWebUrl(tab.url)
}

function sleepTab(id: string) {
  const tab = tabs.find((item) => item.id === id)
  if (!tab || !canSleep(tab)) return
  destroyView(tab)
  tab.favicon = null
  emitNow()
}

function leaveFullscreen(tab: Tab | null) {
  if (!tab?.fullscreen) return
  tab.fullscreen = false
  const contents = tab.view?.webContents
  if (!contents || contents.isDestroyed()) return
  void contents.executeJavaScript('document.exitFullscreen && document.exitFullscreen()', true).catch(() => {})
}

function loadErrorMessage(code: number, description: string): string {
  if (code === -105) return 'That address could not be found.'
  if (code === -106) return 'You appear to be offline.'
  if (code === -102) return 'The site refused the connection.'
  if (code === -7 || code === -118) return 'The site took too long to respond.'
  if (code <= -200 && code >= -220) return 'The site certificate could not be trusted.'
  const clean = description.trim()
  return clean || 'This page did not open.'
}

function attachPage(tab: Tab, view: BrowserView) {
  const contents = view.webContents
  contents.setWindowOpenHandler(({ url }) => {
    openExternalOrTab(url)
    return { action: 'deny' }
  })
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (!isWebUrl(url)) {
      event.preventDefault()
      if (isSafeExternal(url)) void shell.openExternal(url)
      return
    }
    const next = upgradeHttps(url, prefs.httpsOnly)
    if (next !== url) {
      event.preventDefault()
      void contents.loadURL(next)
    }
  }
  contents.on('will-navigate', guard)
  contents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
    if (isMainFrame) guard(event, url)
  })
  contents.on('certificate-error', (event, _url, _error, _certificate, callback) => {
    event.preventDefault()
    callback(false)
  })
  contents.on('did-start-loading', () => {
    tab.loading = true
    tab.error = null
    showActive()
    emitNow()
  })
  contents.on('did-stop-loading', () => {
    tab.loading = false
    emitNow()
  })
  const onUrl = (_event: unknown, url: string) => {
    if (tab.view !== view || tab.isNewTab || !isWebUrl(url)) return
    tab.url = url
    rememberVisit(url, tab.title)
    scheduleSession()
    emitNow()
  }
  contents.on('did-navigate', onUrl)
  contents.on('did-navigate-in-page', (event, url, main) => {
    if (main) onUrl(event, url)
  })
  contents.on('page-title-updated', (_event, title) => {
    if (tab.view !== view || tab.isNewTab) return
    tab.title = title || tab.url || 'New Tab'
    rememberTitle(tab.url, tab.title)
    emitNow()
  })
  contents.on('page-favicon-updated', (_event, favicons) => {
    const icon = favicons.find((item) => item.startsWith('http') || item.startsWith('data:'))
    tab.favicon = icon && icon.length < 100_000 ? icon : null
    emitNow()
  })
  contents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return
    tab.loading = false
    tab.error = loadErrorMessage(code, description)
    tab.title = 'Unable to open'
    showActive()
    emitNow()
  })
  // Chromium's audibility threshold misses quiet media. Start routing at playback.
  const mediaChanged = (playing: boolean) => {
    if (tab.view !== view || tab.mediaPlaying === playing) return
    tab.mediaPlaying = playing
    if (!tab.audible) emitNow()
  }
  contents.on('media-started-playing', () => mediaChanged(true))
  contents.on('media-paused', () => mediaChanged(false))
  contents.on('did-navigate', () => mediaChanged(false))
  contents.on('audio-state-changed', (audioEvent) => {
    if (tab.view !== view) return
    tab.audible = audioEvent.audible
    emitNow()
  })
  contents.on('zoom-changed', () => {
    if (activeTabId === tab.id) emitNow()
  })
  contents.on('found-in-page', (_event, result) => {
    if (activeTabId !== tab.id) return
    shellSend('find:result', { active: result.activeMatchOrdinal, total: result.matches })
  })
  contents.on('enter-html-full-screen', () => {
    if (activeTabId !== tab.id) return
    tab.fullscreen = true
    layout()
  })
  contents.on('leave-html-full-screen', () => {
    tab.fullscreen = false
    layout()
  })
  if (tab.muted) contents.setAudioMuted(true)
}

function ensureView(tab: Tab): BrowserView {
  if (tab.view && !tab.view.webContents.isDestroyed()) return tab.view
  const view = new BrowserView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: true,
      backgroundThrottling: true,
    },
  })
  view.setBackgroundColor(theme.bg)
  attachPage(tab, view)
  tab.view = view
  return view
}

function blankTab(): Tab {
  return {
    id: crypto.randomUUID(),
    title: 'New Tab',
    url: '',
    favicon: null,
    isNewTab: true,
    loading: false,
    pinned: false,
    muted: false,
    audible: false,
    mediaPlaying: false,
    error: null,
    fullscreen: false,
    view: null,
  }
}

function createTab(input?: string) {
  if (tabs.length >= MAX_TABS) return
  const tab = blankTab()
  const activeIndex = tabs.findIndex((item) => item.id === activeTabId)
  const firstUnpinned = tabs.findIndex((item) => !item.pinned)
  let index = activeIndex === -1 ? tabs.length : activeIndex + 1
  const min = firstUnpinned === -1 ? tabs.length : firstUnpinned
  if (index < min) index = min
  tabs.splice(index, 0, tab)
  activeTabId = tab.id
  showActive()
  emitNow()
  scheduleSession()
  if (typeof input === 'string' && input.trim()) void loadInTab(tab, input)
}

function closeTab(id: string) {
  const index = tabs.findIndex((tab) => tab.id === id)
  if (index === -1) return
  const [tab] = tabs.splice(index, 1)
  if (!tab) return
  if (!tab.isNewTab && isWebUrl(tab.url)) {
    closedTabs.push({ closedAt: Date.now(), url: tab.url, pinned: tab.pinned })
    if (closedTabs.length > 20) closedTabs.shift()
  }
  leaveFullscreen(tab)
  destroyView(tab)
  if (tabs.length === 0) {
    createTab()
    return
  }
  if (activeTabId === id) activeTabId = tabs[Math.min(index, tabs.length - 1)]?.id ?? null
  showActive()
  emitNow()
  scheduleSession()
}

function switchTab(id: string) {
  if (id === activeTabId || !tabs.some((tab) => tab.id === id)) return
  leaveFullscreen(activeTab())
  activeTabId = id
  scheduleSession()
  showActive()
  emitNow()
}

// Move to the target's original slot. Resolve both IDs at drop time in case a tab closed.
function moveTab(id: string, targetId: string) {
  const from = tabs.findIndex(tab => tab.id === id)
  const to = tabs.findIndex(tab => tab.id === targetId)
  if (from < 0 || to < 0 || from === to || tabs[from].pinned !== tabs[to].pinned) return
  const [tab] = tabs.splice(from, 1)
  tabs.splice(to, 0, tab)
  scheduleSession()
  emitNow()
}

function pinTab(id: string) {
  const index = tabs.findIndex((tab) => tab.id === id)
  if (index === -1) return
  const [tab] = tabs.splice(index, 1)
  if (!tab) return
  tab.pinned = !tab.pinned
  if (tab.pinned) {
    const firstUnpinned = tabs.findIndex((item) => !item.pinned)
    tabs.splice(firstUnpinned === -1 ? tabs.length : firstUnpinned, 0, tab)
  } else {
    const pinnedCount = tabs.filter((item) => item.pinned).length
    tabs.splice(pinnedCount, 0, tab)
  }
  scheduleSession()
  emitNow()
}

function muteTab(id: string) {
  const tab = tabs.find((item) => item.id === id)
  if (!tab) return
  tab.muted = !tab.muted
  scheduleSession()
  const contents = tab.view?.webContents
  if (contents && !contents.isDestroyed()) contents.setAudioMuted(tab.muted)
  emitNow()
}

function copyUrl(id?: string) {
  const tab = (id ? tabs.find((item) => item.id === id) : activeTab()) ?? null
  if (!tab || !isWebUrl(tab.url)) return
  clipboard.writeText(tab.url)
}

function reopenTab() {
  if (tabs.length >= MAX_TABS) return
  const item = closedTabs.pop()
  if (!item) return
  createTab(item.url)
  const tab = activeTab()
  if (tab && item.pinned && !tab.pinned) pinTab(tab.id)
}

function cycle(backward: boolean) {
  if (tabs.length < 2) return
  const index = tabs.findIndex((tab) => tab.id === activeTabId)
  const next = backward ? (index - 1 + tabs.length) % tabs.length : (index + 1) % tabs.length
  switchTab(tabs[next]?.id ?? '')
}

async function loadInTab(tab: Tab, input: string) {
  const resolved = resolveAddress(input, searchTemplate(prefs.search), prefs.httpsOnly)
  if (!resolved) return
  if (resolved === 'ember://newtab') {
    tab.isNewTab = true
    tab.loading = false
    tab.error = null
    tab.url = ''
    tab.title = 'New Tab'
    showActive()
    emitNow()
    scheduleSession()
    return
  }
  if (!isWebUrl(resolved)) return
  tab.isNewTab = false
  tab.error = null
  tab.url = resolved
  tab.loading = true
  if (!tab.title || tab.title === 'New Tab') tab.title = 'Loading'
  const view = ensureView(tab)
  showActive()
  emitNow()
  try {
    await view.webContents.loadURL(resolved)
  } catch {
    tab.loading = false
    emitNow()
  }
}

function navigate(input: string) {
  const tab = activeTab()
  if (!tab) return
  return loadInTab(tab, input)
}

function back() {
  const tab = activeTab()
  const contents = tab?.view?.webContents
  if (!tab || !contents || contents.isDestroyed()) return
  if (tab.isNewTab || tab.error) {
    if (tab.isNewTab) {
      if (!isWebUrl(contents.getURL())) return
      tab.isNewTab = false
      tab.error = null
      tab.url = contents.getURL()
      tab.title = contents.getTitle() || tab.url
      showActive()
      scheduleSession()
      emitNow()
      return
    }
    tab.isNewTab = false
    tab.error = null
    if (isWebUrl(contents.getURL())) tab.url = contents.getURL()
    if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack()
    else {
      showActive()
      emitNow()
    }
    return
  }
  if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack()
}

function forward() {
  const tab = activeTab()
  const contents = tab?.view?.webContents
  if (!tab || tab.isNewTab || !contents || contents.isDestroyed()) return
  tab.error = null
  if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward()
}

function reload(ignoringCache = false) {
  const tab = activeTab()
  const contents = tab?.view?.webContents
  if (!tab || tab.isNewTab || !contents || contents.isDestroyed()) return
  tab.error = null
  if (ignoringCache) contents.reloadIgnoringCache()
  else contents.reload()
}

function stop() {
  const contents = activeTab()?.view?.webContents
  if (!contents || contents.isDestroyed()) return
  contents.stop()
}

function openExternalOrTab(url: string) {
  const resolved = resolveAddress(url, searchTemplate(prefs.search), prefs.httpsOnly)
  if (resolved && isWebUrl(resolved)) {
    createTab(resolved)
    return
  }
  if (isSafeExternal(url)) void shell.openExternal(url)
}

function openInitialTabs() {
  const saved = prefs.restoreSession ? readSession() : []
  if (saved.length === 0) {
    createTab()
    return
  }
  const ordered = [...saved.filter((item) => item.pinned), ...saved.filter((item) => !item.pinned)]
  for (const item of ordered) {
    const tab = blankTab()
    tab.pinned = item.pinned
    tab.isNewTab = false
    tab.url = item.url
    tab.title = item.title
    tab.muted = item.muted
    tabs.push(tab)
  }
  activeTabId = (tabs[ordered.findIndex((item) => item.active)] ?? tabs[0])?.id ?? null
  showActive()
  emitNow()
}

function focusShell() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  mainWindow.webContents.focus()
}

function focusUrl() {
  focusShell()
  shellSend('chrome:focus-url')
}

function zoom(direction: 'in' | 'out' | 'reset', target?: WebContents) {
  const contents = target && !target.isDestroyed() ? target : activePage()
  if (!contents) return
  if (direction === 'reset') contents.setZoomFactor(1)
  else {
    const current = contents.getZoomFactor()
    const next =
      direction === 'in'
        ? (ZOOM_STEPS.find((step) => step > current + 0.01) ?? 3)
        : ([...ZOOM_STEPS].reverse().find((step) => step < current - 0.01) ?? 0.5)
    contents.setZoomFactor(next)
  }
  emitNow()
}

function findInPage(text: string, forward: boolean, again: boolean) {
  const contents = activePage()
  if (!contents) return
  const query = text.slice(0, 200)
  if (!query.trim()) {
    contents.stopFindInPage('clearSelection')
    shellSend('find:result', { active: 0, total: 0 })
    return
  }
  contents.findInPage(query, { forward, findNext: again })
}

function stopFind() {
  activePage()?.stopFindInPage('clearSelection')
}

function handleShortcut(event: { preventDefault(): void }, input: KeyInput) {
  const key = input.key.toLowerCase()
  const ctrl = input.control || input.meta
  const { alt, shift, code } = input
  if (ctrl && !alt && (code === 'Equal' || code === 'NumpadAdd')) {
    event.preventDefault()
    zoom('in')
    return
  }
  if (ctrl && !alt && (code === 'Minus' || code === 'NumpadSubtract')) {
    event.preventDefault()
    zoom('out')
    return
  }
  if (ctrl && !alt && !shift && (code === 'Digit0' || code === 'Numpad0')) {
    event.preventDefault()
    zoom('reset')
    return
  }
  if (ctrl && !shift && !alt && /^[1-9]$/.test(key)) {
    event.preventDefault()
    const tab = tabs[key === '9' ? tabs.length - 1 : Number(key) - 1]
    if (tab) switchTab(tab.id)
    return
  }
  if (ctrl && shift && !alt && key === 'a') {
    event.preventDefault()
    focusShell()
    shellSend('chrome:tabs')
    return
  }
  if (ctrl && shift && key === 't') {
    event.preventDefault()
    reopenTab()
    return
  }
  if (ctrl && !shift && key === 't') {
    event.preventDefault()
    createTab()
    return
  }
  if (ctrl && shift && key === 'w') {
    event.preventDefault()
    mainWindow?.close()
    return
  }
  if (ctrl && !shift && key === 'w') {
    event.preventDefault()
    if (activeTabId) closeTab(activeTabId)
    return
  }
  if (ctrl && !shift && key === 'l') {
    event.preventDefault()
    focusUrl()
    return
  }
  if (ctrl && !shift && key === 'f') {
    event.preventDefault()
    focusShell()
    shellSend('chrome:find')
    return
  }
  if (ctrl && !shift && key === 'd') {
    event.preventDefault()
    toggleBookmark()
    return
  }
  if (ctrl && !shift && key === 'h') {
    event.preventDefault()
    focusShell()
    shellSend('chrome:library')
    return
  }
  if ((ctrl && key === 'r') || key === 'f5') {
    event.preventDefault()
    reload(shift)
    return
  }
  if (alt && key === 'arrowleft') {
    event.preventDefault()
    back()
    return
  }
  if (alt && key === 'arrowright') {
    event.preventDefault()
    forward()
    return
  }
  if (ctrl && key === 'tab') {
    event.preventDefault()
    cycle(shift)
  }
}

function cookieKey(mark: Pick<CookieMark, 'domain' | 'path' | 'name'>): string {
  return `${mark.domain}\u0000${mark.path}\u0000${mark.name}`
}

function scheduleCookieWrite() {
  if (cookieTimer) return
  cookieTimer = setTimeout(() => {
    cookieTimer = null
    flushCookieMarks()
  }, 400)
}

function flushCookieMarks() {
  if (cookieTimer) {
    clearTimeout(cookieTimer)
    cookieTimer = null
  }
  try {
    writeJson(userFile('cookies.json'), [...cookieMarks.values()])
  } catch (error) {
    console.error('Failed to save cookie ledger', error)
  }
}

function watchCookies() {
  session.defaultSession.cookies.on('changed', (_event, cookie, _cause, removed) => {
    const record: CookieMark = {
      domain: cookie.domain ?? '',
      path: cookie.path || '/',
      name: cookie.name,
      secure: cookie.secure === true,
      timestamp: Date.now(),
    }
    if (!record.domain || !record.name) return
    const key = cookieKey(record)
    if (removed) cookieMarks.delete(key)
    else {
      cookieMarks.set(key, record)
      if (cookieMarks.size > 5000) {
        const oldest = [...cookieMarks.entries()].sort((a, b) => a[1].timestamp - b[1].timestamp)
        for (const [drop] of oldest.slice(0, cookieMarks.size - 5000)) cookieMarks.delete(drop)
      }
    }
    scheduleCookieWrite()
  })
}

function safeFilename(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 180).replace(/[. ]+$/g, '')
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'download'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(cleaned)) return `download-${cleaned}`
  return cleaned
}

function uniqueDownloadPath(filename: string): string {
  const dir = path.resolve(app.getPath('downloads'))
  const ext = path.extname(filename)
  const base = ext ? filename.slice(0, -ext.length) : filename
  let candidate = path.join(dir, filename)
  let count = 1
  const reserved = new Set(downloads.filter(entry => entry.item).map(entry => entry.path.toLowerCase()))
  while (reserved.has(candidate.toLowerCase()) || fs.existsSync(candidate)) {
    const suffix = count < 100 ? count : crypto.randomUUID()
    candidate = path.join(dir, `${base} (${suffix})${ext}`)
    count += 1
  }
  if (path.dirname(path.resolve(candidate)) !== dir) return path.join(dir, 'download')
  return candidate
}

function publishDownloadsSoon(immediate = false) {
  if (immediate) {
    if (downloadTimer) {
      clearTimeout(downloadTimer)
      downloadTimer = null
    }
    emitNow()
    return
  }
  if (downloadTimer) return
  downloadTimer = setTimeout(() => {
    downloadTimer = null
    emitNow()
  }, 150)
}

function watchDownloads() {
  session.defaultSession.on('will-download', (_event, item) => {
    const savePath = uniqueDownloadPath(safeFilename(item.getFilename()))
    item.setSavePath(savePath)
    const record: DownloadRecord = {
      id: crypto.randomUUID(),
      filename: path.basename(savePath),
      path: savePath,
      received: 0,
      total: item.getTotalBytes(),
      state: 'progressing',
      item,
    }
    downloads.unshift(record)
    while (downloads.length > 8) {
      const extra = downloads.findIndex((entry, index) => index > 0 && entry.state !== 'progressing')
      if (extra === -1) break
      downloads.splice(extra, 1)
    }
    const touch = () => {
      record.received = item.getReceivedBytes()
      record.total = item.getTotalBytes()
      record.state = item.getState()
    }
    item.on('updated', () => {
      touch()
      publishDownloadsSoon()
    })
    item.on('done', (_doneEvent, state) => {
      touch()
      record.state = state
      record.item = null
      publishDownloadsSoon(true)
    })
    publishDownloadsSoon(true)
  })
}

function originsTouched(since: number): string[] {
  const origins = new Set<string>()
  for (const entry of history) {
    if (since !== 0 && entry.timestamp < since) continue
    try {
      origins.add(new URL(entry.url).origin)
    } catch {
      // Skip a malformed history row.
    }
  }
  return [...origins]
}

async function removeCookiesSince(since: number) {
  const due = [...cookieMarks.entries()].filter(([, mark]) => mark.timestamp >= since)
  await Promise.all(
    due.map(async ([key, mark]) => {
      const host = mark.domain.replace(/^\./, '')
      if (!host) return
      const protocol = mark.secure ? 'https' : 'http'
      const pathName = mark.path.startsWith('/') ? mark.path : `/${mark.path}`
      try {
        await session.defaultSession.cookies.remove(`${protocol}://${host}${pathName}`, mark.name)
      } catch {
        // The cookie may already have been removed with its origin.
      }
      cookieMarks.delete(key)
    }),
  )
  flushCookieMarks()
}

async function burn(timeframe: Timeframe): Promise<FireResult> {
  const since = timeframeToSince(timeframe, Date.now())
  const origins = originsTouched(since)
  session.defaultSession.flushStorageData()

  if (timeframe === 'all') {
    await session.defaultSession.clearStorageData({ storages: [...STORAGE_TYPES] })
    await session.defaultSession.clearCache()
    await session.defaultSession.clearData({ dataTypes: [...DATA_TYPES] })
    await session.defaultSession.clearAuthCache()
    cookieMarks.clear()
    flushCookieMarks()
  } else {
    if (origins.length > 0) {
      await session.defaultSession.clearData({
        dataTypes: [...DATA_TYPES],
        origins,
        originMatchingMode: 'origin-in-all-contexts',
      })
      for (const origin of origins) {
        await session.defaultSession.clearStorageData({ origin, storages: [...STORAGE_TYPES] })
      }
    }
    await session.defaultSession.clearCache()
    await removeCookiesSince(since)
  }

  for (let i = closedTabs.length - 1; i >= 0; i--) {
    if (closedTabs[i].closedAt >= since) closedTabs.splice(i, 1)
  }
  recentBlocks.length = 0
  const before = history.length
  history = since === 0 ? [] : history.filter((entry) => entry.timestamp < since)
  const historyRemoved = before - history.length
  flushHistory()

  const script =
    timeframe === 'all'
      ? 'try{localStorage.clear();sessionStorage.clear()}catch(e){}'
      : 'try{sessionStorage.clear()}catch(e){}'

  for (const tab of tabs) {
    const contents = tab.view?.webContents
    if (!contents || contents.isDestroyed()) continue
    if (timeframe === 'all') contents.navigationHistory.clear()
    const pageUrl = contents.getURL()
    let pageOrigin = ''
    if (isWebUrl(pageUrl)) {
      try {
        pageOrigin = new URL(pageUrl).origin
      } catch {
        pageOrigin = ''
      }
    }
    const touched = timeframe === 'all' || (!!pageOrigin && origins.includes(pageOrigin))
    if (!touched) continue
    try {
      await contents.executeJavaScript(script, true)
    } catch {
      // The page can be mid-navigation. Storage is already cleared at session level.
    }
  }

  emitNow()
  return {
    ok: true,
    timeframe,
    historyRemoved,
    originsCleared: origins.length,
    cacheCleared: true,
  }
}

function applyEqualizer(next: Equalizer) {
  equalizer = next
  if (equalizerTimer) clearTimeout(equalizerTimer)
  equalizerTimer = setTimeout(flushEqualizer, 400)
}

function flushEqualizer() {
  if (!equalizerTimer) return
  clearTimeout(equalizerTimer)
  equalizerTimer = null
  writeJson(userFile('equalizer.json'), equalizer)
}

function isShell(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame && isAppUrl(event.senderFrame.url)
}

function asInsets(value: unknown): ChromeInsets | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Partial<ChromeInsets>
  const parts = [raw.top, raw.right, raw.bottom, raw.left]
  if (!parts.every((part) => typeof part === 'number' && Number.isFinite(part))) return null
  const clamp = (part: number) => Math.max(0, Math.min(4000, Math.round(part)))
  return {
    top: clamp(raw.top ?? 0),
    right: clamp(raw.right ?? 0),
    bottom: clamp(raw.bottom ?? 0),
    left: clamp(raw.left ?? 0),
  }
}

function asPoint(value: unknown): { id: string; x: number; y: number } | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as { id?: unknown; x?: unknown; y?: unknown }
  if (typeof raw.id !== 'string' || typeof raw.x !== 'number' || typeof raw.y !== 'number') return null
  if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null
  return { id: raw.id, x: raw.x, y: raw.y }
}

function registerIpc() {
  ipcMain.handle('browser:get-state', (event) => (isShell(event) ? snapshot() : null))
  ipcMain.handle('browser:navigate', (event, input: unknown) => {
    if (!isShell(event) || typeof input !== 'string' || input.length > 8000) return
    return navigate(input)
  })
  ipcMain.handle('browser:back', (event) => {
    if (isShell(event)) back()
  })
  ipcMain.handle('browser:forward', (event) => {
    if (isShell(event)) forward()
  })
  ipcMain.handle('browser:reload', (event) => {
    if (isShell(event)) reload()
  })
  ipcMain.handle('browser:stop', (event) => {
    if (isShell(event)) stop()
  })
  ipcMain.handle('browser:create-tab', (event, input: unknown) => {
    if (!isShell(event)) return
    createTab(typeof input === 'string' ? input : undefined)
  })
  ipcMain.handle('browser:close-tab', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    closeTab(id)
  })
  ipcMain.handle('browser:switch-tab', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    switchTab(id)
  })
  ipcMain.handle('browser:duplicate', (event) => {
    if (!isShell(event)) return
    const tab = activeTab()
    if (!tab || tab.isNewTab || !isWebUrl(tab.url)) createTab()
    else createTab(tab.url)
  })
  ipcMain.handle('browser:reopen', (event) => {
    if (isShell(event)) reopenTab()
  })
  ipcMain.handle('browser:move-tab', (event, id: unknown, targetId: unknown) => {
    if (isShell(event) && typeof id === 'string' && typeof targetId === 'string') moveTab(id, targetId)
  })
  ipcMain.handle('browser:pin', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    pinTab(id)
  })
  ipcMain.handle('browser:sleep', (event, id: unknown) => {
    if (isShell(event) && typeof id === 'string') sleepTab(id)
  })
  ipcMain.handle('browser:mute', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    muteTab(id)
  })
  ipcMain.handle('browser:copy-url', (event) => {
    if (isShell(event)) copyUrl()
  })
  ipcMain.on('browser:tab-menu', (event, value: unknown) => {
    if (!isShell(event)) return
    const point = asPoint(value)
    if (!point) return
    showTabMenu(point.id, point.x, point.y)
  })
  ipcMain.on('chrome:insets', (event, value: unknown) => {
    if (!isShell(event)) return
    const next = asInsets(value)
    if (!next) return
    insets = next
    layout()
  })
  ipcMain.handle('privacy:fire', (event, timeframe: unknown) => {
    if (!isShell(event) || !isTimeframe(timeframe)) throw new Error('Unknown timeframe')
    return burn(timeframe)
  })
  ipcMain.on('theme:get-sync', (event) => {
    event.returnValue = isShell(event) ? theme : DEFAULT_THEME
  })
  ipcMain.on('theme:set', (event, value: unknown) => {
    if (!isShell(event)) return
    const next = sanitizeTheme(value)
    if (!next) return
    theme = next
    writeJson(userFile('theme.json'), theme)
    paintBackground()
  })
  ipcMain.on('prefs:get-sync', (event) => {
    event.returnValue = isShell(event) ? prefs : DEFAULT_PREFS
  })
  ipcMain.handle('prefs:set', (event, value: unknown) => {
    if (!isShell(event)) return DEFAULT_PREFS
    const previous = prefs.restoreSession
    prefs = sanitizePrefs(value)
    writeJson(userFile('prefs.json'), prefs)
    if (previous !== prefs.restoreSession) flushSession()
    return prefs
  })
  ipcMain.handle('equalizer:source', (event, id) => {
    if (!isShell(event) || !equalizer.enabled) return null
    const tab = tabs.find(t => t.id === id)
    const contents = tab?.view?.webContents
    if (!tab || (!tab.audible && !tab.mediaPlaying) || tab.muted || !contents || contents.isDestroyed()) return null
    const source = contents.getMediaSourceId(event.sender)
    pendingAudio.set(contents, Date.now() + 5000)
    return source
  })
  ipcMain.handle('equalizer:profiles', event => {
    if (!isShell(event)) return []
    const file = userFile('eq-profiles.json')
    if (fs.existsSync(file)) return sanitizeProfiles(readJson(file))
    const old = readJson(userFile('music/collections.json')) as { profiles?: unknown } | null
    const profiles = sanitizeProfiles(old?.profiles)
    writeJson(file, profiles)
    return profiles
  })
  ipcMain.on('equalizer:profiles', (event, profiles) => {
    if (isShell(event)) writeJson(userFile('eq-profiles.json'), sanitizeProfiles(profiles))
  })
  ipcMain.handle('equalizer:get', (event) => (isShell(event) ? equalizer : DEFAULT_EQ))
  ipcMain.on('equalizer:set', (event, value: unknown) => {
    if (!isShell(event)) return
    applyEqualizer(sanitizeEq(value))
  })
  ipcMain.handle('blocklist:get', (event) => (isShell(event) ? [...extraDomains] : []))
  ipcMain.handle('blocklist:set', (event, value: unknown) => {
    if (!isShell(event)) return []
    const lines = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
    extraDomains = parseDomainList(lines.join('\n'))
    writeJson(userFile('blocklist.json'), extraDomains)
    return [...extraDomains]
  })
  ipcMain.handle('bookmarks:list', (event) => (isShell(event) ? bookmarks.map((item) => ({ ...item })) : []))
  ipcMain.handle('bookmarks:toggle', (event) => (isShell(event) ? toggleBookmark() : false))
  ipcMain.handle('bookmarks:remove', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return []
    removeBookmark(id)
    return bookmarks.map((item) => ({ ...item }))
  })
  ipcMain.handle('history:list', (event, query: unknown) => {
    if (!isShell(event)) return []
    return queryHistory(typeof query === 'string' ? query.slice(0, 200) : '', 200)
  })
  ipcMain.handle('history:remove', (event, url: unknown) => {
    if (!isShell(event) || typeof url !== 'string') return
    removeHistory(url)
  })
  ipcMain.handle('library:suggest', (event, query: unknown) => {
    if (!isShell(event) || typeof query !== 'string') return []
    return suggest(query.slice(0, 200))
  })
  ipcMain.on('find:start', (event, value: unknown) => {
    if (!isShell(event) || !value || typeof value !== 'object') return
    const raw = value as { text?: unknown; forward?: unknown; again?: unknown }
    if (typeof raw.text !== 'string') return
    findInPage(raw.text, raw.forward !== false, raw.again === true)
  })
  ipcMain.on('find:stop', (event) => {
    if (isShell(event)) stopFind()
  })
  ipcMain.on('zoom:set', (event, direction: unknown) => {
    if (!isShell(event)) return
    if (direction === 'in' || direction === 'out' || direction === 'reset') zoom(direction)
  })
  ipcMain.on('downloads:cancel', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    const record = downloads.find((item) => item.id === id)
    if (record?.item && record.state === 'progressing') record.item.cancel()
  })
  ipcMain.on('downloads:open', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    const record = downloads.find((item) => item.id === id)
    if (record && record.state === 'completed') void shell.openPath(record.path)
  })
  ipcMain.on('downloads:show', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    const record = downloads.find((item) => item.id === id)
    if (record) shell.showItemInFolder(record.path)
  })
  ipcMain.on('downloads:clear', (event) => {
    if (!isShell(event)) return
    for (let index = downloads.length - 1; index >= 0; index -= 1) {
      if (downloads[index]?.state !== 'progressing') downloads.splice(index, 1)
    }
    emitNow()
  })
  ipcMain.on('window:minimize', (event) => {
    if (isShell(event)) mainWindow?.minimize()
  })
  ipcMain.on('window:maximize', (event) => {
    if (!isShell(event) || !mainWindow) return
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })
  ipcMain.on('window:close', (event) => {
    if (isShell(event)) mainWindow?.close()
  })
}

function paintBackground() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(theme.bg)
  for (const tab of tabs) {
    if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.setBackgroundColor(theme.bg)
  }
}

function installMenu() {
  const menu = Menu.buildFromTemplate([
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => reload() },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Ember',
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: 'About Ember',
              message: 'Ember',
              detail: `Version ${app.getVersion()}\nBy Tsukuyo\nCopyright (c) 2026 Cesar Cabrera\n\nA privacy-first desktop browser. Bookmarks, history, and downloads stay on this computer.\n\nCesar Cabrera is not liable for how Ember is used, including use that breaks YouTube's terms.`,
            })
          },
        },
      ],
    },
  ])
  Menu.setApplicationMenu(menu)
}

function tabForContents(contents: WebContents): Tab | null {
  return tabs.find((tab) => tab.view?.webContents.id === contents.id) ?? null
}

function showContextMenu(contents: WebContents, params: ContextMenuParams) {
  if (contents.isDestroyed() || contents.getURL().startsWith('devtools://')) return
  const isShellContents = !!mainWindow && contents.id === mainWindow.webContents.id
  const template: MenuItemConstructorOptions[] = []
  if (params.isEditable) {
    template.push(
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    )
  } else if (params.selectionText.trim()) {
    template.push({ role: 'copy' })
  }
  const selected = params.selectionText.replace(/\s+/g, ' ').trim()
  if (!isShellContents && selected) {
    const query = selected.slice(0, 200)
    template.push({
      label: `Search for "${selected.slice(0, 48)}"`,
      click: () => createTab(query),
    })
  }
  if (!isShellContents && params.linkURL) {
    template.push(
      { label: 'Open link in new tab', click: () => openExternalOrTab(params.linkURL) },
      { label: 'Copy link', click: () => clipboard.writeText(params.linkURL) },
    )
    if (isWebUrl(params.linkURL)) {
      template.push({ label: 'Download link', click: () => contents.downloadURL(params.linkURL) })
    }
  }
  if (!isShellContents && params.mediaType === 'image' && isWebUrl(params.srcURL)) {
    template.push(
      { label: 'Open image in new tab', click: () => openExternalOrTab(params.srcURL) },
      { label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) },
    )
  }
  if (!isShellContents && isWebUrl(contents.getURL())) {
    const pageUrl = contents.getURL()
    const saved = bookmarks.some((item) => item.url === pageUrl)
    template.push(
      {
        label: saved ? 'Remove bookmark' : 'Bookmark this page',
        click: () => toggleBookmarkUrl(pageUrl, contents.getTitle()),
      },
      { label: 'Copy page address', click: () => clipboard.writeText(pageUrl) },
    )
  }
  const owner = isShellContents ? null : tabForContents(contents)
  if (owner) {
    if (template.length > 0) template.push({ type: 'separator' })
    template.push(
      { label: 'Back', enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
      {
        label: 'Forward',
        enabled: contents.navigationHistory.canGoForward(),
        click: () => contents.navigationHistory.goForward(),
      },
      { label: 'Reload', click: () => contents.reload() },
      { label: 'Duplicate tab', click: () => createTab(owner.url) },
      {
        label: 'Find',
        click: () => {
          switchTab(owner.id)
          focusShell()
          shellSend('chrome:find')
        },
      },
      { label: 'Zoom in', click: () => zoom('in', contents) },
      { label: 'Zoom out', click: () => zoom('out', contents) },
      { label: 'Actual size', click: () => zoom('reset', contents) },
    )
  }
  if (!app.isPackaged) {
    template.push({ type: 'separator' }, { label: 'Inspect', click: () => contents.inspectElement(params.x, params.y) })
  }
  if (template.length === 0) return
  Menu.buildFromTemplate(template).popup({ window: mainWindow ?? undefined })
}

function showTabMenu(id: string, x: number, y: number) {
  const tab = tabs.find((item) => item.id === id)
  if (!tab || !mainWindow || mainWindow.isDestroyed()) return
  const template: MenuItemConstructorOptions[] = [
    { label: 'New tab', click: () => createTab() },
    { label: 'Duplicate', enabled: !tab.isNewTab && isWebUrl(tab.url), click: () => createTab(tab.url) },
    { label: tab.pinned ? 'Unpin tab' : 'Pin tab', click: () => pinTab(tab.id) },
    { label: tab.muted ? 'Unmute tab' : 'Mute tab', enabled: !tab.isNewTab, click: () => muteTab(tab.id) },
    { label: 'Copy address', enabled: isWebUrl(tab.url), click: () => copyUrl(tab.id) },
    { label: 'Close tab', click: () => closeTab(tab.id) },
    { type: 'separator' },
    { label: 'Reopen closed tab', enabled: closedTabs.length > 0, click: () => reopenTab() },
  ]
  Menu.buildFromTemplate(template).popup({
    window: mainWindow,
    x: Math.round(x),
    y: Math.round(y),
  })
}

function readSavedWindow(): SavedWindow {
  const raw = readJson(userFile('window.json'))
  const fallback: SavedWindow = { width: 1280, height: 840, maximized: false }
  if (!raw || typeof raw !== 'object') return fallback
  const value = raw as Partial<SavedWindow>
  const width = typeof value.width === 'number' ? Math.round(value.width) : fallback.width
  const height = typeof value.height === 'number' ? Math.round(value.height) : fallback.height
  return {
    x: typeof value.x === 'number' ? Math.round(value.x) : undefined,
    y: typeof value.y === 'number' ? Math.round(value.y) : undefined,
    width: Math.max(760, Math.min(4000, width)),
    height: Math.max(560, Math.min(3000, height)),
    maximized: value.maximized === true,
  }
}

function windowIsVisible(bounds: { x: number; y: number; width: number; height: number }): boolean {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea
    return (
      bounds.x < area.x + area.width - 80 &&
      bounds.x + bounds.width > area.x + 80 &&
      bounds.y < area.y + area.height - 80 &&
      bounds.y + 48 > area.y
    )
  })
}

function saveWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const bounds = mainWindow.getNormalBounds()
  writeJson(userFile('window.json'), {
    ...bounds,
    maximized: mainWindow.isMaximized(),
  })
}

function preloadPath(): string {
  const candidates = ['preload.js', 'preload.mjs', 'preload.cjs'].map((name) => path.join(dirname, name))
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]
}

function createWindow() {
  const saved = readSavedWindow()
  const positioned =
    saved.x !== undefined &&
    saved.y !== undefined &&
    windowIsVisible({ x: saved.x, y: saved.y, width: saved.width, height: saved.height })

  mainWindow = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    minWidth: 760,
    minHeight: 560,
    x: positioned ? saved.x : undefined,
    y: positioned ? saved.y : undefined,
    show: false,
    backgroundColor: theme.bg,
    title: 'Ember',
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: true,
      backgroundThrottling: true,
    },
  })

  mainWindow.setMenuBarVisibility(false)
  mainWindow.webContents.setZoomMode('disabled')
  if (saved.maximized) mainWindow.maximize()
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })
  mainWindow.on('resize', layout)
  mainWindow.on('maximize', () => {
    layout()
    mainWindow?.webContents.send('window:maximized', true)
  })
  mainWindow.on('unmaximize', () => {
    layout()
    mainWindow?.webContents.send('window:maximized', false)
  })
  mainWindow.on('close', saveWindow)
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (!app.isPackaged && devUrl) void mainWindow.loadURL(devUrl)
  else void mainWindow.loadFile(path.join(dirname, '../dist/index.html'))
}
