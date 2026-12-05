import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent, OpenDialogOptions } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { parseFile } from 'music-metadata'
import type { IAudioMetadata } from 'music-metadata'
import {
  AUDIO_EXTENSIONS,
  NO_LYRICS,
  lyricsFromText,
  sanitizeCollections,
  sanitizePlayer,
  youtubeVideoId,
} from '../shared/music'
import type { Collections, ImportProgress, ImportResult, Lyrics, MusicInit, PlayerSaved, Track } from '../shared/music'
import { addLink, dismissLinks, findAlternatives, initLinks, linkJobs, replaceTrack, searchOnline, stopAllLinks, stopLink } from './music-links'

const SCHEME = 'ember-media'
const MAX_TRACKS = 20000
const MAX_DEPTH = 12
const MAX_COVER_BYTES = 8 * 1024 * 1024
const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.weba': 'audio/webm',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const token = crypto.randomBytes(16).toString('hex')
const tracks = new Map<string, Track>()
let player: PlayerSaved = sanitizePlayer(null)
let playerTimer: NodeJS.Timeout | null = null
let collections: Collections = sanitizeCollections(null)
let collectionsTimer: NodeJS.Timeout | null = null
let loudnessTimer: NodeJS.Timeout | null = null
let importing: Promise<ImportResult> | null = null
let isShell: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean = () => false
let getWindow: () => BrowserWindow | null = () => null

export function registerMusicScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
    },
  ])
}

export function musicCsp(): string {
  return `${SCHEME}:`
}

function musicDir(...parts: string[]): string {
  return path.join(app.getPath('userData'), 'music', ...parts)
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

function trackId(file: string): string {
  return crypto.createHash('sha1').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 20)
}

function text(value: unknown, fallback: string, limit = 300): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : fallback
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : null
}

function readLibrary(value: unknown) {
  if (!Array.isArray(value)) return
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Partial<Track>
    if (typeof raw.id !== 'string' || typeof raw.path !== 'string') continue
    if (!/^[a-f0-9]{20}$/.test(raw.id)) continue
    tracks.set(raw.id, {
      id: raw.id,
      path: raw.path,
      title: text(raw.title, path.parse(raw.path).name),
      artist: text(raw.artist, 'Unknown artist'),
      album: text(raw.album, 'Unknown album'),
      albumArtist: text(raw.albumArtist, text(raw.artist, 'Unknown artist')),
      track: count(raw.track),
      disc: count(raw.disc),
      year: count(raw.year),
      genre: text(raw.genre, ''),
      duration: typeof raw.duration === 'number' && Number.isFinite(raw.duration) ? Math.max(0, raw.duration) : 0,
      cover: typeof raw.cover === 'string' && /^[a-f0-9]{40}\.(jpg|png|webp|gif)$/.test(raw.cover) ? raw.cover : null,
      added: typeof raw.added === 'number' ? raw.added : Date.now(),
      source: typeof raw.source === 'string' && /^https:\/\//.test(raw.source) ? raw.source.slice(0, 500) : null,
      loudness: typeof raw.loudness === 'number' && Number.isFinite(raw.loudness) && raw.loudness < 0 && raw.loudness > -80 ? raw.loudness : null,
      version: typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 0 ? raw.version : 0,
    })
    if (tracks.size >= MAX_TRACKS) break
  }
}

function saveLibrary() {
  writeJson(musicDir('library.json'), [...tracks.values()])
}

function send(channel: string, payload: unknown) {
  const window = getWindow()
  if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
}

function publishLibrary() {
  send('music:library', [...tracks.values()])
}

function notFound(): Response {
  return new Response(null, { status: 404 })
}

async function serveFile(file: string, range: string | null): Promise<Response> {
  let size: number
  try {
    const stat = await fs.promises.stat(file)
    if (!stat.isFile()) return notFound()
    size = stat.size
  } catch {
    return notFound()
  }
  const headers: Record<string, string> = {
    'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  }
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
  if (match && (match[1] || match[2])) {
    let start: number
    let end: number
    if (match[1]) {
      start = Number(match[1])
      end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
    } else {
      start = Math.max(0, size - Number(match[2]))
      end = size - 1
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
    }
    const body = Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream
    return new Response(body, {
      status: 206,
      headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` },
    })
  }
  const body = Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream
  return new Response(body, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
}

function installProtocol() {
  protocol.handle(SCHEME, (request) => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return notFound()
    }
    if (url.hostname !== token) return notFound()
    const [kind, name] = url.pathname.split('/').filter(Boolean)
    if (kind === 'track' && name) {
      const track = tracks.get(name)
      return track ? serveFile(track.path, request.headers.get('range')) : notFound()
    }
    if (kind === 'cover' && name && /^[a-f0-9]{40}\.(jpg|png|webp|gif)$/.test(name)) {
      return serveFile(musicDir('covers', name), null)
    }
    return notFound()
  })
}

function isAudio(file: string): boolean {
  return (AUDIO_EXTENSIONS as readonly string[]).includes(path.extname(file).toLowerCase())
}

async function collect(inputs: string[]): Promise<string[]> {
  const found: string[] = []
  const seen = new Set<string>()
  const walk = async (target: string, depth: number) => {
    if (found.length >= MAX_TRACKS || depth > MAX_DEPTH) return
    let stat: fs.Stats
    try {
      stat = await fs.promises.stat(target)
    } catch {
      return
    }
    if (stat.isFile()) {
      const key = path.resolve(target).toLowerCase()
      if (isAudio(target) && !seen.has(key)) {
        seen.add(key)
        found.push(path.resolve(target))
      }
      return
    }
    if (!stat.isDirectory()) return
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(target, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      if (entry.isDirectory() || entry.isFile()) await walk(path.join(target, entry.name), depth + 1)
    }
  }
  for (const input of inputs) await walk(input, 0)
  return found
}

function storeCover(data: Uint8Array, ext: string): string | null {
  if (data.byteLength === 0 || data.byteLength > MAX_COVER_BYTES) return null
  const name = `${crypto.createHash('sha1').update(data).digest('hex')}.${ext}`
  const file = musicDir('covers', name)
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, data)
  }
  return name
}

function saveCover(metadata: IAudioMetadata): string | null {
  const picture = metadata.common.picture?.find((item) => item.type?.toLowerCase().includes('front')) ?? metadata.common.picture?.[0]
  if (!picture) return null
  const format = picture.format.toLowerCase()
  const ext = format.includes('png') ? 'png' : format.includes('webp') ? 'webp' : format.includes('gif') ? 'gif' : 'jpg'
  return storeCover(picture.data, ext)
}

async function folderCover(file: string): Promise<string | null> {
  const dir = path.dirname(file)
  for (const name of ['cover.jpg', 'folder.jpg', 'cover.png', 'folder.png', 'front.jpg', 'album.jpg']) {
    const candidate = path.join(dir, name)
    try {
      const data = await fs.promises.readFile(candidate)
      if (data.byteLength === 0 || data.byteLength > MAX_COVER_BYTES) continue
      const ext = name.endsWith('.png') ? 'png' : 'jpg'
      const stored = `${crypto.createHash('sha1').update(data).digest('hex')}.${ext}`
      const target = musicDir('covers', stored)
      if (!fs.existsSync(target)) {
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, data)
      }
      return stored
    } catch {
      continue
    }
  }
  return null
}

async function readTrack(file: string): Promise<Track> {
  const metadata = await parseFile(file, { duration: true })
  const common = metadata.common
  const artist = text(common.artist ?? common.artists?.join(', '), 'Unknown artist')
  return {
    id: trackId(file),
    path: file,
    title: text(common.title, path.parse(file).name),
    artist,
    album: text(common.album, 'Unknown album'),
    albumArtist: text(common.albumartist, artist),
    track: count(common.track?.no),
    disc: count(common.disk?.no),
    year: count(common.year),
    genre: text(common.genre?.[0], ''),
    duration: metadata.format.duration && Number.isFinite(metadata.format.duration) ? metadata.format.duration : 0,
    cover: saveCover(metadata) ?? (await folderCover(file)),
    added: Date.now(),
    source: null,
    loudness: null,
    version: 0,
  }
}

async function runImport(inputs: string[]): Promise<ImportResult> {
  const files = await collect(inputs)
  const fresh = files.filter((file) => !tracks.has(trackId(file))).slice(0, Math.max(0, MAX_TRACKS - tracks.size))
  const result: ImportResult = { added: 0, skipped: files.length - fresh.length, failed: 0 }
  const progress: ImportProgress = { done: 0, total: fresh.length, running: true }
  send('music:progress', progress)
  let cursor = 0
  let lastPublish = Date.now()
  const worker = async () => {
    while (cursor < fresh.length) {
      const file = fresh[cursor]
      cursor += 1
      try {
        const track = await readTrack(file)
        tracks.set(track.id, track)
        result.added += 1
      } catch {
        result.failed += 1
      }
      progress.done += 1
      send('music:progress', progress)
      if (Date.now() - lastPublish > 1200) {
        lastPublish = Date.now()
        publishLibrary()
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  progress.running = false
  send('music:progress', progress)
  if (result.added > 0) saveLibrary()
  publishLibrary()
  return result
}

function importPaths(inputs: string[]): Promise<ImportResult> {
  const clean = inputs.filter((item) => typeof item === 'string' && path.isAbsolute(item)).slice(0, 2000)
  const previous = importing ?? Promise.resolve({ added: 0, skipped: 0, failed: 0 })
  const next = previous.then(() => runImport(clean))
  importing = next
  void next.finally(() => {
    if (importing === next) importing = null
  })
  return next
}

async function pick(kind: 'files' | 'folder'): Promise<ImportResult | null> {
  const window = getWindow()
  const options: OpenDialogOptions = {
    title: kind === 'files' ? 'Add songs' : 'Add a music folder',
    properties: kind === 'files' ? ['openFile', 'multiSelections'] : ['openDirectory', 'multiSelections'],
    filters: kind === 'files' ? [{ name: 'Audio', extensions: AUDIO_EXTENSIONS.map((ext) => ext.slice(1)) }] : undefined,
  }
  const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
  if (picked.canceled || picked.filePaths.length === 0) return null
  return importPaths(picked.filePaths)
}

function isDownload(file: string): boolean {
  return path.resolve(file).toLowerCase().startsWith((musicDir('downloads') + path.sep).toLowerCase())
}

function removeTracks(ids: string[]) {
  let changed = false
  for (const id of ids) {
    const track = tracks.get(id)
    if (!track) continue
    tracks.delete(id)
    changed = true
    if (isDownload(track.path)) {
      fs.promises.rm(track.path, { force: true }).catch(() => {})
      fs.promises.rm(lyricsCachePath(id), { force: true }).catch(() => {})
    }
  }
  if (!changed) return
  saveLibrary()
  publishLibrary()
}

function lyricsCachePath(id: string): string {
  return musicDir('lyrics', `${id}.txt`)
}

async function tagLyrics(file: string): Promise<Lyrics> {
  try {
    const metadata = await parseFile(file, { skipCovers: true, duration: false })
    for (const tag of metadata.common.lyrics ?? []) {
      if (tag.syncText.length > 2 && tag.timeStampFormat === 2) {
        const lines = tag.syncText
          .filter((item) => typeof item.timestamp === 'number')
          .map((item) => ({ time: (item.timestamp ?? 0) / 1000, text: item.text.trim(), words: null }))
          .sort((a, b) => a.time - b.time)
        if (lines.length > 0) return { synced: true, lines, source: 'tags' }
      }
      if (tag.text?.trim()) return lyricsFromText(tag.text, 'tags')
    }
  } catch {
    return NO_LYRICS
  }
  return NO_LYRICS
}

async function onlineLyrics(track: Track): Promise<Lyrics> {
  const attempt = async (url: string) => {
    const response = await net.fetch(url, { headers: { 'User-Agent': 'Ember Browser (local music player)' } })
    if (!response.ok) return null
    return (await response.json()) as unknown
  }
  const cleanTitle = track.title
    .replace(/\s*[([][^)\]]*\b(feat|ft|featuring|remaster(ed)?|live|version|edit|mono|stereo|deluxe|bonus|explicit|official|audio|video|lyrics?)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(\d{4}\s+)?(remaster(ed)?|single version|radio edit|mono|stereo).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  const mainArtist = track.artist.split(/,|&| feat\.? | ft\.? | x /i)[0]?.trim() || track.artist
  const album = track.album && track.album !== 'Unknown album' ? track.album : ''
  const exact = (title: string, artist: string, withAlbum: boolean) => {
    const query = new URLSearchParams({ track_name: title, artist_name: artist })
    if (withAlbum && album) query.set('album_name', album)
    if (track.duration > 0) query.set('duration', String(Math.round(track.duration)))
    return attempt(`https://lrclib.net/api/get?${query.toString()}`).catch(() => null)
  }
  const search = async (params: Record<string, string>) => {
    const list = await attempt(`https://lrclib.net/api/search?${new URLSearchParams(params).toString()}`).catch(() => null)
    if (!Array.isArray(list)) return null
    const usable = list.filter((item): item is { syncedLyrics?: unknown; plainLyrics?: unknown; duration?: unknown } => !!item && typeof item === 'object')
    const score = (item: { syncedLyrics?: unknown; plainLyrics?: unknown; duration?: unknown }) => {
      let value = typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim() ? 10 : typeof item.plainLyrics === 'string' && item.plainLyrics.trim() ? 2 : -100
      if (track.duration > 0 && typeof item.duration === 'number') {
        const diff = Math.abs(item.duration - track.duration)
        value += diff <= 2 ? 12 : diff <= 6 ? 6 : diff <= 15 ? 0 : -20
      }
      return value
    }
    const best = [...usable].sort((a, b) => score(b) - score(a))[0]
    return best && score(best) > 0 ? best : null
  }
  let found: unknown =
    (await exact(track.title, track.artist, true)) ??
    (await exact(cleanTitle, mainArtist, true)) ??
    (await exact(cleanTitle, mainArtist, false)) ??
    (await search({ track_name: cleanTitle, artist_name: mainArtist })) ??
    (await search({ q: `${mainArtist} ${cleanTitle}` }))
  if (found && typeof found === 'object' && track.duration > 0) {
    const length = (found as { duration?: unknown }).duration
    if (typeof length === 'number' && Math.abs(length - track.duration) > 20) found = null
  }
  if (!found || typeof found !== 'object') return NO_LYRICS
  const record = found as { syncedLyrics?: unknown; plainLyrics?: unknown; instrumental?: unknown }
  const body =
    typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim()
      ? record.syncedLyrics
      : typeof record.plainLyrics === 'string'
        ? record.plainLyrics
        : ''
  if (!body.trim()) return NO_LYRICS
  try {
    fs.mkdirSync(musicDir('lyrics'), { recursive: true })
    fs.writeFileSync(lyricsCachePath(track.id), body.slice(0, 200_000))
  } catch {
    // The cache is a convenience. The lyrics still show this session.
  }
  return lyricsFromText(body, 'lrclib')
}

async function lyricsFor(id: string, online: boolean): Promise<Lyrics> {
  const track = tracks.get(id)
  if (!track) return NO_LYRICS
  const parsed = path.parse(track.path)
  for (const candidate of [path.join(parsed.dir, `${parsed.name}.lrc`), path.join(parsed.dir, `${parsed.name}.txt`)]) {
    try {
      const body = await fs.promises.readFile(candidate, 'utf8')
      const lyrics = lyricsFromText(body, 'file')
      if (lyrics.lines.length > 0) return lyrics
    } catch {
      continue
    }
  }
  const fromTags = await tagLyrics(track.path)
  if (fromTags.synced) return fromTags
  try {
    const cached = await fs.promises.readFile(lyricsCachePath(id), 'utf8')
    const lyrics = lyricsFromText(cached, 'lrclib')
    if (lyrics.lines.length > 0) return lyrics
  } catch {
    // Nothing cached yet.
  }
  if (online) {
    const found = await onlineLyrics(track).catch(() => NO_LYRICS)
    if (found.lines.length > 0) return found
  }
  return fromTags
}

function savePlayer(value: unknown) {
  player = sanitizePlayer(value)
  if (playerTimer) clearTimeout(playerTimer)
  playerTimer = setTimeout(flushData, 800)
}

export function flushMusic() {
  stopAllLinks()
  flushData()
}

function flushData() {
  if (collectionsTimer) {
    clearTimeout(collectionsTimer)
    collectionsTimer = null
    writeJson(musicDir('collections.json'), collections)
  }
  if (loudnessTimer) {
    clearTimeout(loudnessTimer)
    loudnessTimer = null
    saveLibrary()
  }
  if (!playerTimer) return
  clearTimeout(playerTimer)
  playerTimer = null
  writeJson(musicDir('player.json'), player)
}

export function initMusic(options: {
  isShell: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean
  window: () => BrowserWindow | null
}) {
  isShell = options.isShell
  getWindow = options.window
  readLibrary(readJson(musicDir('library.json')))
  player = sanitizePlayer(readJson(musicDir('player.json')))
  installProtocol()
  initLinks({
    dir: musicDir,
    send,
    trackId,
    hasTrack: (id) => tracks.has(id),
    findSource: (source) => {
      const video = youtubeVideoId(source)
      for (const track of tracks.values()) {
        if (!track.source) continue
        if (track.source === source || (video !== null && youtubeVideoId(track.source) === video)) return track.id
      }
      return null
    },
    addTrack: (track) => {
      tracks.set(track.id, track)
      saveLibrary()
      publishLibrary()
    },
    getTrack: (id) => tracks.get(id) ?? null,
    updateTrack: (track) => {
      if (!tracks.has(track.id)) return
      tracks.set(track.id, track)
      saveLibrary()
      publishLibrary()
    },
    discardFile: (file) => {
      if (isDownload(file)) fs.promises.rm(file, { force: true }).catch(() => {})
    },
    storeCover,
  })
  collections = sanitizeCollections(readJson(musicDir('collections.json')))

  ipcMain.handle('music:init', (event): MusicInit | null => {
    if (!isShell(event)) return null
    return { base: `${SCHEME}://${token}`, tracks: [...tracks.values()], player, links: linkJobs(), collections }
  })
  ipcMain.on('music:collections', (event, value: unknown) => {
    if (!isShell(event)) return
    collections = sanitizeCollections(value)
    if (collectionsTimer) clearTimeout(collectionsTimer)
    collectionsTimer = setTimeout(flushData, 800)
  })
  ipcMain.on('music:loudness', (event, id: unknown, value: unknown) => {
    if (!isShell(event) || typeof id !== 'string' || typeof value !== 'number' || !Number.isFinite(value)) return
    const track = tracks.get(id)
    if (!track || value >= 0 || value <= -80) return
    tracks.set(id, { ...track, loudness: Math.round(value * 10) / 10 })
    if (loudnessTimer) clearTimeout(loudnessTimer)
    loudnessTimer = setTimeout(() => {
      loudnessTimer = null
      saveLibrary()
      publishLibrary()
    }, 1500)
  })
  ipcMain.handle('music:search', (event, query: unknown) => (isShell(event) ? searchOnline(query) : { ok: false, message: 'Not allowed.' }))
  ipcMain.handle('music:alternatives', (event, id: unknown) => (isShell(event) ? findAlternatives(id) : []))
  ipcMain.handle('music:replace', (event, id: unknown, video: unknown) => (isShell(event) ? replaceTrack(id, video) : false))
  ipcMain.handle('music:link', (event, url: unknown) => {
    if (!isShell(event)) return { ok: false, message: 'Not allowed.' }
    return addLink(url)
  })
  ipcMain.on('music:link-stop', (event, id: unknown) => {
    if (isShell(event)) stopLink(id)
  })
  ipcMain.on('music:link-dismiss', (event) => {
    if (isShell(event)) dismissLinks()
  })
  ipcMain.handle('music:pick', (event, kind: unknown) => {
    if (!isShell(event) || (kind !== 'files' && kind !== 'folder')) return null
    return pick(kind)
  })
  ipcMain.handle('music:import', (event, paths: unknown) => {
    if (!isShell(event) || !Array.isArray(paths)) return null
    return importPaths(paths.filter((item): item is string => typeof item === 'string'))
  })
  ipcMain.on('music:remove', (event, ids: unknown) => {
    if (!isShell(event) || !Array.isArray(ids)) return
    removeTracks(ids.filter((item): item is string => typeof item === 'string'))
  })
  ipcMain.on('music:show', (event, id: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return
    const track = tracks.get(id)
    if (track) shell.showItemInFolder(track.path)
  })
  ipcMain.handle('music:lyrics', (event, id: unknown, online: unknown) => {
    if (!isShell(event) || typeof id !== 'string') return NO_LYRICS
    return lyricsFor(id, online === true)
  })
  ipcMain.on('music:save', (event, value: unknown) => {
    if (!isShell(event)) return
    savePlayer(value)
  })
}
