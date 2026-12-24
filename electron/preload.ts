import { contextBridge, ipcRenderer } from 'electron'
import type {
  Bookmark,
  BrowserState,
  ChromeInsets,
  EmberApi,
  Equalizer,
  FindState,
  Preferences,
  Theme,
  Timeframe,
} from '../shared/types'

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_event: unknown, value: T) => listener(value)
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

function listen(channel: string, listener: () => void): () => void {
  const wrapped = () => listener()
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

const api: EmberApi = {
  tabAudioSource: id => ipcRenderer.invoke('equalizer:source', id),
  getEqProfiles: () => ipcRenderer.invoke('equalizer:profiles'),
  setEqProfiles: profiles => ipcRenderer.send('equalizer:profiles', profiles),
  getState: () => ipcRenderer.invoke('browser:get-state'),
  onState: (listener) => subscribe<BrowserState>('browser:state', listener),
  navigate: (input) => ipcRenderer.invoke('browser:navigate', input),
  back: () => ipcRenderer.invoke('browser:back'),
  forward: () => ipcRenderer.invoke('browser:forward'),
  reload: () => ipcRenderer.invoke('browser:reload'),
  stop: () => ipcRenderer.invoke('browser:stop'),
  createTab: (input) => ipcRenderer.invoke('browser:create-tab', input),
  closeTab: (id) => ipcRenderer.invoke('browser:close-tab', id),
  switchTab: (id) => ipcRenderer.invoke('browser:switch-tab', id),
  duplicateTab: () => ipcRenderer.invoke('browser:duplicate'),
  reopenTab: () => ipcRenderer.invoke('browser:reopen'),
  moveTab: (id, targetId) => ipcRenderer.invoke('browser:move-tab', id, targetId),
  pinTab: (id) => ipcRenderer.invoke('browser:pin', id),
  sleepTab: (id) => ipcRenderer.invoke('browser:sleep', id),
  onTabs: (listener) => listen('chrome:tabs', listener),
  muteTab: (id) => ipcRenderer.invoke('browser:mute', id),
  copyUrl: () => ipcRenderer.invoke('browser:copy-url'),
  showTabMenu: (id, x, y) => {
    ipcRenderer.send('browser:tab-menu', { id, x, y })
  },
  setInsets: (insets: ChromeInsets) => {
    ipcRenderer.send('chrome:insets', insets)
  },
  fire: (timeframe: Timeframe) => ipcRenderer.invoke('privacy:fire', timeframe),
  getThemeSync: () => ipcRenderer.sendSync('theme:get-sync'),
  setTheme: (theme: Theme) => {
    ipcRenderer.send('theme:set', theme)
  },
  getPrefsSync: () => ipcRenderer.sendSync('prefs:get-sync'),
  setPrefs: (prefs: Preferences) => ipcRenderer.invoke('prefs:set', prefs),
  getEqualizer: () => ipcRenderer.invoke('equalizer:get'),
  setEqualizer: (eq: Equalizer) => {
    ipcRenderer.send('equalizer:set', eq)
  },
  getBlocklist: () => ipcRenderer.invoke('blocklist:get'),
  setBlocklist: (domains) => ipcRenderer.invoke('blocklist:set', domains),
  getBookmarks: () => ipcRenderer.invoke('bookmarks:list'),
  onBookmarks: (listener) => subscribe<Bookmark[]>('library:bookmarks', listener),
  toggleBookmark: () => ipcRenderer.invoke('bookmarks:toggle'),
  removeBookmark: (id) => ipcRenderer.invoke('bookmarks:remove', id),
  getHistory: (query) => ipcRenderer.invoke('history:list', query),
  removeHistory: (url) => ipcRenderer.invoke('history:remove', url),
  suggest: (query) => ipcRenderer.invoke('library:suggest', query),
  find: (text, forward, again) => {
    ipcRenderer.send('find:start', { text, forward, again })
  },
  stopFind: () => {
    ipcRenderer.send('find:stop')
  },
  onFind: (listener) => subscribe<FindState>('find:result', listener),
  onFindRequest: (listener) => listen('chrome:find', listener),
  onLibrary: (listener) => listen('chrome:library', listener),
  zoom: (direction) => {
    ipcRenderer.send('zoom:set', direction)
  },
  cancelDownload: (id) => {
    ipcRenderer.send('downloads:cancel', id)
  },
  openDownload: (id) => {
    ipcRenderer.send('downloads:open', id)
  },
  showDownload: (id) => {
    ipcRenderer.send('downloads:show', id)
  },
  clearDownloads: () => {
    ipcRenderer.send('downloads:clear')
  },
  minimize: () => {
    ipcRenderer.send('window:minimize')
  },
  toggleMaximize: () => {
    ipcRenderer.send('window:maximize')
  },
  close: () => {
    ipcRenderer.send('window:close')
  },
  onMaximized: (listener) => subscribe<boolean>('window:maximized', listener),
  onFocusUrl: (listener) => listen('chrome:focus-url', listener),
}

contextBridge.exposeInMainWorld('ember', api)
