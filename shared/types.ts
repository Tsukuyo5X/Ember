import type {
  Alternative,
  Collections,
  ImportProgress,
  ImportResult,
  LinkJob,
  Lyrics,
  MiniCommand,
  MiniState,
  MusicInit,
  PlayerSaved,
  SearchResult,
  Track,
} from './music'

export type Timeframe = '15m' | '1h' | '2h' | '24h' | 'all'

export type SearchEngineId = 'duckduckgo' | 'brave' | 'startpage' | 'mojeek' | 'wikipedia'

export type Density = 'comfortable' | 'compact'

export type TextSize = 'small' | 'default' | 'large'

export interface Shortcut {
  label: string
  url: string
}

export type EqPresetId = 'flat' | 'bass' | 'treble' | 'vocal' | 'speech' | 'rock' | 'electronic' | 'acoustic' | 'night'

export interface Equalizer {
  enabled: boolean
  preset: EqPresetId | 'custom'
  preamp: number
  bands: number[]
}

export interface Preferences {
  search: SearchEngineId
  httpsOnly: boolean
  density: Density
  textSize: TextSize
  bookmarkBar: boolean
  restoreSession: boolean
  shortcuts: Shortcut[]
}

export interface TabState {
  id: string
  title: string
  url: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  favicon: string | null
  sleeping: boolean
  canSleep: boolean
  isNewTab: boolean
  page: 'music' | null
  pinned: boolean
  muted: boolean
  audible: boolean
  error: string | null
}

export interface DownloadState {
  id: string
  filename: string
  received: number
  total: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  path: string
}

export interface Bookmark {
  id: string
  url: string
  title: string
  created: number
}

export interface HistoryItem {
  url: string
  title: string
  timestamp: number
}

export interface Suggestion {
  kind: 'bookmark' | 'history' | 'search'
  title: string
  url: string
  detail: string
}

export interface FindState {
  active: number
  total: number
}

export interface BrowserState {
  tabs: TabState[]
  activeTabId: string | null
  blockedCount: number
  recentBlocks: string[]
  historyCount: number
  downloads: DownloadState[]
  bookmarked: boolean
  zoom: number
}

export interface ChromeInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface Theme {
  bg: string
  chrome: string
  elevated: string
  text: string
  muted: string
  accent: string
  tabRadius: number
}

export interface FireResult {
  ok: true
  timeframe: Timeframe
  historyRemoved: number
  originsCleared: number
  cacheCleared: true
}

export interface MusicApi {
  init(): Promise<MusicInit | null>
  pick(kind: 'files' | 'folder'): Promise<ImportResult | null>
  importPaths(paths: string[]): Promise<ImportResult | null>
  pathsForFiles(files: File[]): string[]
  remove(ids: string[]): void
  show(id: string): void
  lyrics(id: string, online: boolean): Promise<Lyrics>
  save(state: PlayerSaved): void
  onLibrary(listener: (tracks: Track[]) => void): () => void
  onProgress(listener: (progress: ImportProgress) => void): () => void
  addLink(url: string): Promise<{ ok: true; id: string } | { ok: false; message: string }>
  stopLink(id: string): void
  dismissLinks(): void
  onLinks(listener: (jobs: LinkJob[]) => void): () => void
  saveCollections(collections: Collections): void
  setLoudness(id: string, loudness: number): void
  search(query: string): Promise<{ ok: true; results: SearchResult[] } | { ok: false; message: string }>
  alternatives(id: string): Promise<Alternative[]>
  replace(id: string, video: string): Promise<boolean>
  mini: {
    toggle(): Promise<boolean>
    send(state: MiniState): void
    onVisible(listener: (visible: boolean) => void): () => void
    onCommand(listener: (command: MiniCommand) => void): () => void
    onState(listener: (state: MiniState) => void): () => void
    command(command: MiniCommand): void
    focusMain(): void
    close(): void
  }
}

export interface EmberApi {
  openMusic(): Promise<void>
  music: MusicApi
  getState(): Promise<BrowserState>
  onState(listener: (state: BrowserState) => void): () => void
  navigate(input: string): Promise<void>
  back(): Promise<void>
  forward(): Promise<void>
  reload(): Promise<void>
  stop(): Promise<void>
  createTab(input?: string): Promise<void>
  closeTab(id: string): Promise<void>
  switchTab(id: string): Promise<void>
  duplicateTab(): Promise<void>
  reopenTab(): Promise<void>
  moveTab(id: string, targetId: string): Promise<void>
  pinTab(id: string): Promise<void>
  sleepTab(id: string): Promise<void>
  onTabs(listener: () => void): () => void
  muteTab(id: string): Promise<void>
  copyUrl(): Promise<void>
  showTabMenu(id: string, x: number, y: number): void
  setInsets(insets: ChromeInsets): void
  fire(timeframe: Timeframe): Promise<FireResult>
  getThemeSync(): Theme
  setTheme(theme: Theme): void
  getPrefsSync(): Preferences
  setPrefs(prefs: Preferences): Promise<Preferences>
  getEqualizer(): Promise<Equalizer>
  setEqualizer(eq: Equalizer): void
  getBlocklist(): Promise<string[]>
  setBlocklist(domains: string[]): Promise<string[]>
  getBookmarks(): Promise<Bookmark[]>
  onBookmarks(listener: (items: Bookmark[]) => void): () => void
  toggleBookmark(): Promise<boolean>
  removeBookmark(id: string): Promise<Bookmark[]>
  getHistory(query: string): Promise<HistoryItem[]>
  removeHistory(url: string): Promise<void>
  suggest(query: string): Promise<Suggestion[]>
  find(text: string, forward: boolean, again: boolean): void
  stopFind(): void
  onFind(listener: (result: FindState) => void): () => void
  onFindRequest(listener: () => void): () => void
  onLibrary(listener: () => void): () => void
  zoom(direction: 'in' | 'out' | 'reset'): void
  cancelDownload(id: string): void
  openDownload(id: string): void
  showDownload(id: string): void
  clearDownloads(): void
  minimize(): void
  toggleMaximize(): void
  close(): void
  onMaximized(listener: (maximized: boolean) => void): () => void
  onFocusUrl(listener: () => void): () => void
}
