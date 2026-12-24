import { sanitizeEq } from './eq'
import type { Equalizer } from './types'

export const AUDIO_EXTENSIONS = ['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.webm', '.weba'] as const

export type RepeatMode = 'off' | 'all' | 'one'

export interface Track {
  id: string
  path: string
  title: string
  artist: string
  album: string
  albumArtist: string
  track: number | null
  disc: number | null
  year: number | null
  genre: string
  duration: number
  cover: string | null
  added: number
  source: string | null
  loudness: number | null
  version: number
}

export interface Playlist {
  id: string
  name: string
  ids: string[]
  created: number
}

export interface Collections {
  playlists: Playlist[]
  favorites: string[]
  recent: string[]
  plays: Record<string, number>
  profiles: { name: string; eq: Equalizer }[]
  privateListening: boolean
  offsets: Record<string, number>
}

export interface MiniState {
  has: boolean
  title: string
  artist: string
  cover: string | null
  playing: boolean
  position: number
  duration: number
  favorite: boolean
}

export type MiniCommand = { type: 'toggle' | 'next' | 'previous' | 'favorite' } | { type: 'seek'; time: number }

export const EMPTY_COLLECTIONS: Collections = { playlists: [], favorites: [], recent: [], offsets: {}, plays: {}, profiles: [], privateListening: false }

export interface Alternative {
  id: string
  title: string
  channel: string
  duration: number
  thumbnail: string | null
}

export interface SearchResult {
  id: string
  title: string
  channel: string
  duration: number
  thumbnail: string | null
  views: number | null
}

export function youtubeSource(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`
}

export function youtubeVideoId(value: string | null | undefined): string | null {
  if (!value) return null
  const text = value.trim()
  if (/^[\w-]{11}$/.test(text)) return text
  try {
    const url = new URL(text)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] ?? ''
      return /^[\w-]{11}$/.test(id) ? id : null
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const fromQuery = url.searchParams.get('v') ?? ''
      if (/^[\w-]{11}$/.test(fromQuery)) return fromQuery
      const shorts = /^\/shorts\/([\w-]{11})/.exec(url.pathname)
      return shorts ? shorts[1] : null
    }
  } catch {
    return null
  }
  return null
}

export const LOUDNESS_TARGET = -15

export function normalizeGain(loudness: number | null): number {
  if (loudness === null || !Number.isFinite(loudness)) return 1
  const decibels = Math.max(-12, Math.min(4, LOUDNESS_TARGET - loudness))
  return 10 ** (decibels / 20)
}

export type LinkService = 'youtube' | 'spotify' | 'apple'

export type LinkPhase = 'queued' | 'setup' | 'reading' | 'downloading' | 'done' | 'failed' | 'stopped'

export interface LinkJob {
  id: string
  url: string
  service: LinkService
  kind: 'track' | 'album' | 'playlist'
  title: string
  phase: LinkPhase
  total: number
  done: number
  failed: number
  current: string | null
  percent: number
  ids: string[]
  message: string | null
}

export function linkService(input: string): LinkService | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') return 'youtube'
  if (host === 'open.spotify.com' && /\/(track|album|playlist)\/[A-Za-z0-9]{22}/.test(url.pathname)) return 'spotify'
  if ((host === 'music.apple.com' || host === 'itunes.apple.com') && /\/(album|song|playlist)\//.test(url.pathname)) return 'apple'
  return null
}

export function findLink(text: string): string | null {
  for (const piece of text.split(/\s+/)) {
    if (piece && linkService(piece)) return piece
  }
  return null
}

export interface PlayerSaved {
  queue: string[]
  original: string[] | null
  index: number
  position: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  rate: number
  keepPitch: boolean
  lyricsOnline: boolean
  crossfade: number
  normalize: boolean
  visualizer: boolean
}

export interface MusicInit {
  base: string
  tracks: Track[]
  player: PlayerSaved
  links: LinkJob[]
  collections: Collections
}

export interface ImportProgress {
  done: number
  total: number
  running: boolean
}

export interface ImportResult {
  added: number
  skipped: number
  failed: number
}

export interface LyricWord {
  time: number
  text: string
}

export interface LyricLine {
  time: number
  text: string
  words: LyricWord[] | null
}

export interface Lyrics {
  synced: boolean
  lines: LyricLine[]
  source: 'file' | 'tags' | 'lrclib' | null
}

export const NO_LYRICS: Lyrics = { synced: false, lines: [], source: null }

export const DEFAULT_PLAYER: PlayerSaved = {
  queue: [],
  original: null,
  index: -1,
  position: 0,
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'off',
  rate: 1,
  keepPitch: true,
  lyricsOnline: false,
  crossfade: 0,
  normalize: true,
  visualizer: true,
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, value))
}

function idList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && /^[a-f0-9]{16,40}$/.test(item)).slice(0, limit)
}

export function sanitizePlayer(input: unknown): PlayerSaved {
  if (!input || typeof input !== 'object') return { ...DEFAULT_PLAYER }
  const raw = input as Partial<PlayerSaved>
  const queue = idList(raw.queue, 20000)
  const original = raw.original === null ? null : idList(raw.original, 20000)
  return {
    queue,
    original: original && original.length > 0 ? original : null,
    index: Math.round(clamp(raw.index, -1, queue.length - 1, -1)),
    position: clamp(raw.position, 0, 86400, 0),
    volume: clamp(raw.volume, 0, 1, DEFAULT_PLAYER.volume),
    muted: raw.muted === true,
    shuffle: raw.shuffle === true,
    repeat: raw.repeat === 'all' || raw.repeat === 'one' ? raw.repeat : 'off',
    rate: clamp(raw.rate, 0.5, 2, 1),
    keepPitch: raw.keepPitch !== false,
    lyricsOnline: raw.lyricsOnline === true,
    crossfade: Math.round(clamp(raw.crossfade, 0, 12, 0)),
    normalize: raw.normalize !== false,
    visualizer: raw.visualizer !== false,
  }
}

export function sanitizeCollections(input: unknown): Collections {
  if (!input || typeof input !== 'object') return { ...EMPTY_COLLECTIONS }
  const raw = input as Partial<Collections>
  const playlists: Playlist[] = []
  const seen = new Set<string>()
  for (const item of Array.isArray(raw.playlists) ? raw.playlists.slice(0, 500) : []) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Partial<Playlist>
    if (typeof entry.id !== 'string' || !/^[a-f0-9]{16}$/.test(entry.id) || seen.has(entry.id)) continue
    seen.add(entry.id)
    const name = typeof entry.name === 'string' ? entry.name.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
    playlists.push({
      id: entry.id,
      name: name || 'Untitled playlist',
      ids: idList(entry.ids, 20000),
      created: typeof entry.created === 'number' && Number.isFinite(entry.created) ? entry.created : Date.now(),
    })
  }
  const offsets: Record<string, number> = {}
  if (raw.offsets && typeof raw.offsets === 'object') {
    for (const [id, value] of Object.entries(raw.offsets).slice(0, 20000)) {
      if (/^[a-f0-9]{16,40}$/.test(id) && typeof value === 'number' && Number.isFinite(value) && value !== 0) {
        offsets[id] = Math.max(-10, Math.min(10, Math.round(value * 100) / 100))
      }
    }
  }
  const plays: Record<string, number> = {}
  for (const [id, count] of Object.entries(raw.plays ?? {}).slice(0, 20000)) {
    if (/^[a-f0-9]{16,40}$/.test(id) && Number.isSafeInteger(count) && count > 0) plays[id] = count
  }
  const profiles = Array.isArray(raw.profiles) ? raw.profiles.slice(0, 32)
    .filter(p => typeof p?.name === 'string' && p.name.trim())
    .map(p => ({ name: p.name.trim().slice(0, 40), eq: sanitizeEq(p.eq) })) : []
  return { plays, profiles, privateListening: raw.privateListening === true, playlists, favorites: idList(raw.favorites, 20000), recent: idList(raw.recent, 200), offsets }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const whole = Math.floor(seconds)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

export function formatTotal(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`
}

const STAMP = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g
const WORD = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g

function stampSeconds(minutes: string, seconds: string): number {
  return Number(minutes) * 60 + Number(seconds.replace(':', '.'))
}

export function looksLikeLrc(text: string): boolean {
  STAMP.lastIndex = 0
  let count = 0
  for (const line of text.split(/\r?\n/)) {
    STAMP.lastIndex = 0
    if (STAMP.test(line)) count += 1
    if (count >= 3) return true
  }
  return false
}

export function parseLrc(text: string): LyricLine[] {
  const offsetMatch = /\[offset:\s*([+-]?\d+)\s*\]/i.exec(text)
  const offset = offsetMatch ? Number(offsetMatch[1]) / 1000 : 0
  const lines: LyricLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const stamps: number[] = []
    STAMP.lastIndex = 0
    let match: RegExpExecArray | null
    let rest = raw
    while ((match = STAMP.exec(raw))) {
      stamps.push(stampSeconds(match[1], match[2]))
      rest = raw.slice(match.index + match[0].length)
    }
    if (stamps.length === 0) continue
    const words: LyricWord[] = []
    WORD.lastIndex = 0
    let wordMatch: RegExpExecArray | null
    const pieces = rest.split(WORD)
    if (pieces.length > 1) {
      while ((wordMatch = WORD.exec(rest))) {
        const after = rest.slice(wordMatch.index + wordMatch[0].length)
        const next = after.search(WORD)
        const content = next === -1 ? after : after.slice(0, next)
        if (content) words.push({ time: stampSeconds(wordMatch[1], wordMatch[2]) - offset, text: content })
      }
    }
    const clean = rest.replace(WORD, '').trim()
    for (const stamp of stamps) {
      lines.push({ time: Math.max(0, stamp - offset), text: clean, words: words.length > 0 ? words : null })
    }
  }
  lines.sort((a, b) => a.time - b.time)
  return lines
}

export function plainLines(text: string): LyricLine[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line, index, all) => line || (index > 0 && all[index - 1]))
    .map((line) => ({ time: -1, text: line, words: null }))
}

export function lyricsFromText(text: string, source: Lyrics['source']): Lyrics {
  if (looksLikeLrc(text)) {
    const lines = parseLrc(text)
    if (lines.length > 0) return { synced: true, lines, source }
  }
  const lines = plainLines(text)
  return lines.length > 0 ? { synced: false, lines, source } : NO_LYRICS
}

export function activeLine(lines: LyricLine[], time: number): number {
  let low = 0
  let high = lines.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (lines[middle].time <= time) {
      found = middle
      low = middle + 1
    } else high = middle - 1
  }
  return found
}
