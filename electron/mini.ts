import { app, BrowserWindow, ipcMain, screen } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import path from 'node:path'
import type { MiniCommand } from '../shared/music'

const WIDTH = 392
const HEIGHT = 148

let mini: BrowserWindow | null = null
let options: {
  preload: () => string
  dist: string
  shell: () => BrowserWindow | null
  isShell: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean
} | null = null

export function isMiniContents(id: number): boolean {
  return !!mini && !mini.isDestroyed() && mini.webContents.id === id
}

export function closeMini() {
  if (mini && !mini.isDestroyed()) mini.close()
}

function fromMini(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return !!mini && !mini.isDestroyed() && event.sender.id === mini.webContents.id
}

function announce(visible: boolean) {
  const shell = options?.shell()
  if (shell && !shell.isDestroyed()) shell.webContents.send('mini:visible', visible)
}

function parseCommand(value: unknown): MiniCommand | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as { type?: unknown; time?: unknown }
  if (raw.type === 'toggle' || raw.type === 'next' || raw.type === 'previous' || raw.type === 'favorite') return { type: raw.type }
  if (raw.type === 'seek' && typeof raw.time === 'number' && Number.isFinite(raw.time)) return { type: 'seek', time: Math.max(0, Math.min(86400, raw.time)) }
  return null
}

function open() {
  if (!options) return
  if (mini && !mini.isDestroyed()) {
    mini.show()
    return
  }
  const area = screen.getPrimaryDisplay().workArea
  const window = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    x: area.x + area.width - WIDTH - 20,
    y: area.y + area.height - HEIGHT - 20,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    minimizable: true,
    frame: false,
    show: false,
    alwaysOnTop: true,
    backgroundColor: '#121216',
    title: 'Ember mini player',
    autoHideMenuBar: true,
    webPreferences: {
      preload: options.preload(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
    },
  })
  mini = window
  window.setAlwaysOnTop(true, 'floating')
  window.setMenuBarVisibility(false)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) window.showInactive()
  })
  window.on('closed', () => {
    if (mini === window) mini = null
    announce(false)
  })
  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (!app.isPackaged && devUrl) void window.loadURL(`${devUrl.replace(/#.*$/, '')}#mini`)
  else void window.loadFile(path.join(options.dist, 'index.html'), { hash: 'mini' })
  window.webContents.once('did-finish-load', () => announce(true))
}

export function initMini(next: NonNullable<typeof options>) {
  options = next
  ipcMain.handle('mini:toggle', (event) => {
    if (!options?.isShell(event)) return false
    if (mini && !mini.isDestroyed()) {
      mini.close()
      return false
    }
    open()
    return true
  })
  ipcMain.on('mini:state', (event, state: unknown) => {
    if (!options?.isShell(event) || !mini || mini.isDestroyed()) return
    mini.webContents.send('mini:state', state)
  })
  ipcMain.on('mini:command', (event, value: unknown) => {
    if (!fromMini(event)) return
    const command = parseCommand(value)
    const shell = options?.shell()
    if (command && shell && !shell.isDestroyed()) shell.webContents.send('mini:command', command)
  })
  ipcMain.on('mini:focus', (event) => {
    if (!fromMini(event)) return
    const shell = options?.shell()
    if (!shell || shell.isDestroyed()) return
    if (shell.isMinimized()) shell.restore()
    shell.show()
    shell.focus()
  })
  ipcMain.on('mini:close', (event) => {
    if (fromMini(event)) closeMini()
  })
}
