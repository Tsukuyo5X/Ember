import { net } from 'electron'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { linkService, youtubeVideoId } from '../shared/music'
import type { Alternative, LinkJob, LinkService, SearchResult, Track } from '../shared/music'

export interface LinkHost {
  dir(...parts: string[]): string
  send(channel: string, payload: unknown): void
  trackId(file: string): string
  hasTrack(id: string): boolean
  findSource(source: string): string | null
  addTrack(track: Track): void
  getTrack(id: string): Track | null
  updateTrack(track: Track): void
  discardFile(file: string): void
  storeCover(data: Buffer, ext: string): string | null
}

interface Item {
  source: string
  title: string
  artist: string
  album: string | null
  albumArtist: string | null
  track: number | null
  disc: number | null
  year: number | null
  genre: string
  duration: number
  cover: string | null
  video: string | null
}

interface Resolved {
  kind: LinkJob['kind']
  title: string
  items: Item[]
}

interface VideoInfo {
  id?: string
  title?: string
  track?: string
  artist?: string
  artists?: string[]
  creator?: string
  album?: string
  uploader?: string
  channel?: string
  duration?: number
  release_year?: number
  thumbnail?: string
  thumbnails?: Array<{ url?: string; width?: number; height?: number }>
  webpage_url?: string
}

const MAX_ITEMS = 300
const MAX_JOBS = 12
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
const BINARY = process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux'
const RELEASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
const UPDATE_AFTER_MS = 5 * 24 * 60 * 60 * 1000
const AUDIO_FORMAT = 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio[acodec!=none]'
const AVOID = ['live', 'cover', 'karaoke', 'instrumental', 'remix', 'sped up', 'slowed', 'reverb', '8d', 'nightcore', 'reaction', 'acoustic', '1 hour', 'loop', 'tutorial', 'lesson', 'piano']

let host: LinkHost | null = null
let binary: Promise<string> | null = null
let updateChecked = false
const jobs: LinkJob[] = []
const pending: Array<{ job: LinkJob }> = []
let running: LinkJob | null = null
const children = new Map<string, Set<ChildProcess>>()

export function initLinks(next: LinkHost) {
  host = next
}

export function linkJobs(): LinkJob[] {
  return jobs.map((job) => ({ ...job, ids: [...job.ids] }))
}

function publish() {
  host?.send('music:links', linkJobs())
}

let publishTimer: NodeJS.Timeout | null = null
function publishSoon() {
  if (publishTimer) return
  publishTimer = setTimeout(() => {
    publishTimer = null
    publish()
  }, 150)
}

function stopped(job: LinkJob): boolean {
  return job.phase === 'stopped'
}

export function addLink(input: unknown): { ok: true; id: string } | { ok: false; message: string } {
  if (typeof input !== 'string' || input.length > 2000) return { ok: false, message: 'That does not look like a link.' }
  const url = input.trim()
  const service = linkService(url)
  if (!service) return { ok: false, message: 'Paste a link from YouTube, YouTube Music, Spotify, or Apple Music.' }
  const active = jobs.find((job) => job.url === url && (job.phase === 'queued' || job.phase === 'setup' || job.phase === 'reading' || job.phase === 'downloading'))
  if (active) return { ok: true, id: active.id }
  const job: LinkJob = {
    id: crypto.randomBytes(6).toString('hex'),
    url,
    service,
    kind: 'track',
    title: url,
    phase: 'queued',
    total: 0,
    done: 0,
    failed: 0,
    current: null,
    percent: 0,
    ids: [],
    message: null,
  }
  jobs.unshift(job)
  for (let index = jobs.length - 1; index >= 0 && jobs.length > MAX_JOBS; index -= 1) {
    const phase = jobs[index].phase
    if (phase === 'done' || phase === 'failed' || phase === 'stopped') jobs.splice(index, 1)
  }
  pending.push({ job })
  publish()
  void pump()
  return { ok: true, id: job.id }
}

export function stopLink(id: unknown) {
  const job = jobs.find((item) => item.id === id)
  if (!job || job.phase === 'done' || job.phase === 'failed' || job.phase === 'stopped') return
  job.phase = 'stopped'
  job.current = null
  job.message = job.ids.length > 0 ? `Stopped. ${job.ids.length} added.` : 'Stopped.'
  for (const child of children.get(job.id) ?? []) child.kill()
  const index = pending.findIndex((item) => item.job === job)
  if (index !== -1) pending.splice(index, 1)
  publish()
}

export function dismissLinks() {
  for (let index = jobs.length - 1; index >= 0; index -= 1) {
    const phase = jobs[index].phase
    if (phase === 'done' || phase === 'failed' || phase === 'stopped') jobs.splice(index, 1)
  }
  publish()
}

export function stopAllLinks() {
  for (const job of jobs) stopLink(job.id)
}

async function pump() {
  if (running) return
  const next = pending.shift()
  if (!next) return
  running = next.job
  try {
    await runJob(next.job)
  } catch (error) {
    if (!stopped(next.job)) {
      next.job.phase = 'failed'
      next.job.message = error instanceof Error ? error.message : 'Something went wrong with that link.'
    }
  } finally {
    next.job.current = null
    running = null
    publish()
    void pump()
  }
}

async function runJob(job: LinkJob) {
  job.phase = 'setup'
  publish()
  const tool = await ensureBinary(job)
  if (stopped(job)) return
  job.phase = 'reading'
  job.message = null
  publish()
  const resolved = await resolve(job, tool)
  if (stopped(job)) return
  if (resolved.items.length === 0) throw new Error('No songs were found at that link.')
  job.title = resolved.title
  job.kind = resolved.kind
  job.total = resolved.items.length
  job.phase = 'downloading'
  publish()
  const results: Array<string | null> = new Array(resolved.items.length).fill(null)
  let cursor = 0
  const worker = async () => {
    while (cursor < resolved.items.length && !stopped(job)) {
      const at = cursor
      cursor += 1
      const item = resolved.items[at]
      job.current = item.artist ? `${item.title} by ${item.artist}` : item.title
      publishSoon()
      try {
        results[at] = await fetchItem(job, tool, item)
      } catch {
        if (stopped(job)) return
        job.failed += 1
      }
      job.done += 1
      const ids = results.filter((id): id is string => id !== null)
      job.ids = ids.filter((id, index) => ids.indexOf(id) === index)
      publishSoon()
    }
  }
  await Promise.all(resolved.items.length > 1 ? [worker(), worker()] : [worker()])
  if (stopped(job)) return
  job.current = null
  if (job.ids.length === 0) {
    job.phase = 'failed'
    job.message = job.total === 1 ? 'That song could not be downloaded.' : 'None of those songs could be downloaded.'
    return
  }
  job.phase = 'done'
  job.message = job.failed > 0 ? `${job.failed} could not be found.` : null
}

function binaryPath(): string {
  if (!host) throw new Error('Music is not ready yet.')
  return host.dir('bin', BINARY)
}

function ensureBinary(job: LinkJob): Promise<string> {
  const target = binaryPath()
  if (fs.existsSync(target)) {
    if (!updateChecked) {
      updateChecked = true
      return maybeUpdate(target, job).then(() => target)
    }
    return Promise.resolve(target)
  }
  if (!binary) {
    binary = downloadBinary(target, job).finally(() => {
      binary = null
    })
  }
  return binary
}

async function maybeUpdate(target: string, job: LinkJob) {
  const fresh = `${target}.next`
  try {
    const age = Date.now() - fs.statSync(target).mtimeMs
    if (age < UPDATE_AFTER_MS) return
    job.message = 'Updating the download helper.'
    publish()
    await downloadBinary(fresh, job)
    fs.rmSync(target, { force: true })
    fs.renameSync(fresh, target)
  } catch {
    fs.rmSync(fresh, { force: true })
  }
}

async function downloadBinary(target: string, job: LinkJob): Promise<string> {
  job.message = 'Getting the download helper. This happens once.'
  publish()
  const sums = await net.fetch(`${RELEASE}/SHA2-256SUMS`)
  if (!sums.ok) throw new Error('The download helper could not be reached. Check your connection.')
  const expected = (await sums.text())
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[1] === BINARY)?.[0]
    ?.toLowerCase()
  if (!expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('The download helper could not be verified.')
  const response = await net.fetch(`${RELEASE}/${BINARY}`)
  if (!response.ok || !response.body) throw new Error('The download helper could not be downloaded.')
  const total = Number(response.headers.get('content-length')) || 0
  const hash = crypto.createHash('sha256')
  const chunks: Buffer[] = []
  let received = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (stopped(job)) {
      await reader.cancel().catch(() => {})
      throw new Error('Stopped.')
    }
    const chunk = Buffer.from(value)
    hash.update(chunk)
    chunks.push(chunk)
    received += chunk.byteLength
    if (total > 0) {
      job.percent = Math.round((received / total) * 100)
      publishSoon()
    }
  }
  if (hash.digest('hex') !== expected) throw new Error('The download helper failed its checksum. Try again.')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temporary = `${target}.download`
  fs.writeFileSync(temporary, Buffer.concat(chunks), { mode: 0o755 })
  const previous = `${target}.previous`
  fs.rmSync(previous, { force: true })
  if (fs.existsSync(target)) fs.renameSync(target, previous)
  fs.renameSync(temporary, target)
  fs.rmSync(previous, { force: true })
  updateChecked = true
  job.percent = 0
  job.message = null
  return target
}

function run(
  job: LinkJob,
  tool: string,
  args: string[],
  options: { timeout?: number; quiet?: boolean; onLine?: (line: string) => void } = {},
): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      tool,
      ['--ignore-config', '--no-warnings', '--no-color', '--js-runtimes', `node:${process.execPath}`, ...args],
      {
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      },
    )
    let set = children.get(job.id)
    if (!set) {
      set = new Set()
      children.set(job.id, set)
    }
    set.add(child)
    let stdout = ''
    let stderr = ''
    let partial = ''
    let timedOut = false
    const timer = options.timeout
      ? setTimeout(() => {
          timedOut = true
          child.kill()
        }, options.timeout)
      : null
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < 50_000_000) stdout += chunk
      if (!options.onLine) return
      partial += chunk
      const lines = partial.split(/\r?\n/)
      partial = lines.pop() ?? ''
      for (const line of lines) options.onLine(line)
    })
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 200_000) stderr += chunk
    })
    child.on('error', (error) => {
      if (timer) clearTimeout(timer)
      set.delete(child)
      reject(error)
    })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      set.delete(child)
      if (partial && options.onLine) options.onLine(partial)
      if (code === 0) resolvePromise(stdout)
      else if (timedOut) reject(new Error('This took too long. Check your connection and try again.'))
      else reject(new Error(friendlyError(stderr)))
    })
  })
}

function friendlyError(stderr: string): string {
  const text = stderr.toLowerCase()
  if (text.includes('private video') || text.includes('video unavailable') || text.includes('not available')) return 'That video is unavailable.'
  if (text.includes('sign in to confirm your age')) return 'That video needs a signed-in account.'
  if (text.includes('sign in to confirm')) return 'YouTube asked for a sign-in check. Try again in a few minutes.'
  if (text.includes('unable to download') || text.includes('getaddrinfo') || text.includes('timed out')) return 'The download stopped. Check your connection.'
  if (text.includes('unsupported url')) return 'That link has no song Ember can read.'
  return 'That link could not be read.'
}

async function fetchText(url: string): Promise<string> {
  const response = await net.fetch(url, { headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' } })
  if (!response.ok) throw new Error(response.status === 404 ? 'That page was not found.' : 'That page could not be loaded.')
  return response.text()
}

async function fetchJson(url: string): Promise<unknown> {
  return JSON.parse(await fetchText(url)) as unknown
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function emptyItem(source: string): Item {
  return { source, title: '', artist: '', album: null, albumArtist: null, track: null, disc: null, year: null, genre: '', duration: 0, cover: null, video: null }
}

function resolve(job: LinkJob, tool: string): Promise<Resolved> {
  const service: LinkService = job.service
  if (service === 'spotify') return resolveSpotify(job.url)
  if (service === 'apple') return resolveApple(job.url)
  return resolveYouTube(job, tool)
}

async function resolveYouTube(job: LinkJob, tool: string): Promise<Resolved> {
  const url = new URL(job.url)
  const single = url.hostname === 'youtu.be' || url.searchParams.has('v') || url.pathname.startsWith('/shorts/')
  const output = await run(job, tool, ['-J', '--flat-playlist', ...(single ? ['--no-playlist'] : ['--playlist-items', `1:${MAX_ITEMS}`]), job.url], {
    timeout: 120_000,
  })
  const info = JSON.parse(output) as VideoInfo & { _type?: string; entries?: Array<VideoInfo & { url?: string }> }
  if (info._type === 'playlist') {
    const items: Item[] = []
    for (const entry of info.entries ?? []) {
      const id = youtubeVideoId(str(entry?.id)) ?? youtubeVideoId(str(entry?.url))
      if (!id) continue
      items.push({
        ...emptyItem(`https://www.youtube.com/watch?v=${id}`),
        title: str(entry.title) || 'Untitled',
        artist: cleanChannel(str(entry.channel) || str(entry.uploader)),
        duration: num(entry.duration) ?? 0,
        video: `https://www.youtube.com/watch?v=${id}`,
      })
      if (items.length >= MAX_ITEMS) break
    }
    return { kind: 'playlist', title: cleanPlaylist(str(info.title)) || 'YouTube playlist', items }
  }
  const id = youtubeVideoId(str(info.id)) ?? ''
  if (!id) return { kind: 'track', title: 'YouTube', items: [] }
  return {
    kind: 'track',
    title: str(info.title) || 'YouTube',
    items: [{ ...emptyItem(`https://www.youtube.com/watch?v=${id}`), title: str(info.title), video: `https://www.youtube.com/watch?v=${id}` }],
  }
}

function cleanPlaylist(title: string): string {
  return title.replace(/^Album - /, '')
}

function cleanChannel(name: string): string {
  return name
    .replace(/\s+-\s+Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/\s+Official$/i, '')
    .trim()
}

async function resolveSpotify(input: string): Promise<Resolved> {
  const match = /\/(track|album|playlist)\/([A-Za-z0-9]{22})/.exec(new URL(input).pathname)
  if (!match) throw new Error('That Spotify link has no song, album, or playlist.')
  const [, kind, id] = match
  const html = await fetchText(`https://open.spotify.com/embed/${kind}/${id}`)
  const data = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html)?.[1]
  if (!data) throw new Error('Spotify did not share the details for that link.')
  const entity = (JSON.parse(data) as { props?: { pageProps?: { state?: { data?: { entity?: Record<string, unknown> } } } } }).props?.pageProps?.state
    ?.data?.entity
  if (!entity) throw new Error('Spotify did not share the details for that link.')
  const image = spotifyImage(entity.visualIdentity)
  if (kind === 'track') {
    const artists = Array.isArray(entity.artists) ? entity.artists.map((artist) => str((artist as { name?: unknown }).name)).filter(Boolean) : []
    const title = str(entity.name) || str(entity.title)
    return {
      kind: 'track',
      title,
      items: [
        {
          ...emptyItem(`https://open.spotify.com/track/${id}`),
          title,
          artist: artists.join(', ') || str(entity.subtitle),
          duration: (num(entity.duration) ?? 0) / 1000,
          cover: image,
        },
      ],
    }
  }
  const list = Array.isArray(entity.trackList) ? (entity.trackList as Array<Record<string, unknown>>) : []
  const name = str(entity.name) || str(entity.title)
  const owner = str(entity.subtitle)
  const items = list.slice(0, MAX_ITEMS).map((row, index) => {
    const trackId = /^spotify:track:([A-Za-z0-9]{22})$/.exec(str(row.uri))?.[1]
    return {
      ...emptyItem(trackId ? `https://open.spotify.com/track/${trackId}` : `${input}#${index + 1}`),
      title: str(row.title),
      artist: str(row.subtitle),
      album: kind === 'album' ? name : null,
      albumArtist: kind === 'album' ? owner : null,
      track: kind === 'album' ? index + 1 : null,
      duration: (num(row.duration) ?? 0) / 1000,
      cover: kind === 'album' ? image : null,
    }
  })
  return { kind: kind === 'album' ? 'album' : 'playlist', title: name || 'Spotify', items: items.filter((item) => item.title) }
}

function spotifyImage(identity: unknown): string | null {
  const images = (identity as { image?: Array<{ url?: unknown; maxWidth?: unknown }> } | undefined)?.image
  if (!Array.isArray(images)) return null
  const best = [...images].sort((a, b) => (Number(b.maxWidth) || 0) - (Number(a.maxWidth) || 0))[0]
  return best && typeof best.url === 'string' && best.url.startsWith('https://') ? best.url : null
}

interface AppleTrack {
  wrapperType?: string
  kind?: string
  trackName?: string
  artistName?: string
  collectionName?: string
  collectionArtistName?: string
  trackTimeMillis?: number
  trackNumber?: number
  discNumber?: number
  releaseDate?: string
  primaryGenreName?: string
  artworkUrl100?: string
  trackViewUrl?: string
  trackId?: number
}

function appleItem(row: AppleTrack): Item {
  const year = Number(str(row.releaseDate).slice(0, 4))
  return {
    ...emptyItem(str(row.trackViewUrl).split('?uo=')[0] || `https://music.apple.com/song/${row.trackId ?? ''}`),
    title: str(row.trackName),
    artist: str(row.artistName),
    album: str(row.collectionName).replace(/ - (Single|EP)$/, '') || null,
    albumArtist: str(row.collectionArtistName) || str(row.artistName) || null,
    track: num(row.trackNumber),
    disc: num(row.discNumber),
    year: year > 1800 ? year : null,
    genre: str(row.primaryGenreName),
    duration: (num(row.trackTimeMillis) ?? 0) / 1000,
    cover: str(row.artworkUrl100) ? str(row.artworkUrl100).replace(/\/\d+x\d+bb\./, '/600x600bb.') : null,
  }
}

async function appleLookup(ids: string[], country: string, entity = false): Promise<AppleTrack[]> {
  const rows: AppleTrack[] = []
  for (let start = 0; start < ids.length; start += 150) {
    const query = new URLSearchParams({ id: ids.slice(start, start + 150).join(','), country, limit: '200' })
    if (entity) query.set('entity', 'song')
    const data = (await fetchJson(`https://itunes.apple.com/lookup?${query.toString()}`)) as { results?: AppleTrack[] }
    rows.push(...(data.results ?? []))
  }
  return rows.filter((row) => row.wrapperType === 'track' && row.kind === 'song')
}

async function resolveApple(input: string): Promise<Resolved> {
  const url = new URL(input)
  const parts = url.pathname.split('/').filter(Boolean)
  const country = /^[a-z]{2}$/i.test(parts[0] ?? '') ? parts[0].toLowerCase() : 'us'
  const kindIndex = parts.findIndex((part) => part === 'album' || part === 'song' || part === 'playlist')
  const kind = parts[kindIndex]
  const id = parts[parts.length - 1] ?? ''
  const songId = url.searchParams.get('i')
  if (kind === 'song' || (kind === 'album' && songId)) {
    const target = kind === 'song' ? id.replace(/^id/, '') : songId!
    const rows = await appleLookup([target], country)
    const items = rows.slice(0, 1).map(appleItem)
    return { kind: 'track', title: items[0]?.title || 'Apple Music', items }
  }
  if (kind === 'album') {
    const rows = await appleLookup([id.replace(/^id/, '')], country, true)
    rows.sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0))
    const items = rows.slice(0, MAX_ITEMS).map(appleItem)
    return { kind: 'album', title: items[0]?.album || 'Apple Music album', items }
  }
  if (kind === 'playlist') {
    const html = await fetchText(input)
    const block = /<script id=["']?schema:music-playlist["']? type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/.exec(html)?.[1]
    if (!block) throw new Error('Apple Music did not share that playlist. It may be private.')
    const data = JSON.parse(block) as { name?: string; track?: Array<{ url?: string }> }
    const ids = (data.track ?? [])
      .map((track) => /\/(\d+)(?:\?|$)/.exec(str(track.url))?.[1])
      .filter((value): value is string => !!value)
      .slice(0, MAX_ITEMS)
    const rows = await appleLookup(ids, country)
    const byId = new Map(rows.map((row) => [String(row.trackId), row]))
    const items = ids.map((value) => byId.get(value)).filter((row): row is AppleTrack => !!row).map(appleItem)
    return { kind: 'playlist', title: str(data.name) || 'Apple Music playlist', items }
  }
  throw new Error('That Apple Music link has no song, album, or playlist.')
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(feat|ft|featuring)\b.*$/, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

interface Candidate {
  id: string
  title: string
  channel: string
  duration: number
  thumbnail: string | null
  score: number
}

async function rankVideos(job: LinkJob, tool: string, item: { title: string; artist: string; album: string | null; duration: number }): Promise<Candidate[]> {
  const artist = item.artist.split(',')[0]?.trim() ?? ''
  const query = `${artist ? `${artist} - ` : ''}${item.title} audio`.replace(/\s+/g, ' ')
  const output = await run(job, tool, ['-J', '--flat-playlist', `ytsearch10:${query}`], { timeout: 60_000 })
  const entries = ((JSON.parse(output) as { entries?: Array<VideoInfo & { live_status?: string }> }).entries ?? []).filter(
    (entry) => typeof entry.id === 'string' && entry.live_status !== 'is_live',
  )
  const wantTitle = normalize(item.title)
  const wantArtist = normalize(artist)
  const sourceText = `${item.title} ${item.album ?? ''}`.toLowerCase()
  const ranked = entries.map((entry, rank): Candidate => {
    const title = str(entry.title).toLowerCase()
    const channel = str(entry.channel || entry.uploader).toLowerCase()
    const plainTitle = normalize(title)
    let score = 8 - rank
    const duration = num(entry.duration)
    if (item.duration > 0 && duration) {
      const diff = Math.abs(duration - item.duration)
      score += diff <= 3 ? 40 : diff <= 8 ? 25 : diff <= 20 ? 5 : -40 - diff / 10
    }
    if (wantTitle && plainTitle.includes(wantTitle)) score += 20
    if (wantArtist && (normalize(channel).includes(wantArtist) || plainTitle.includes(wantArtist))) score += 15
    if (channel.endsWith(' - topic')) score += 25
    if (title.includes('official audio')) score += 6
    for (const word of AVOID) {
      if (new RegExp(`\\b${word}\\b`).test(title) && !sourceText.includes(word)) score -= 30
    }
    return {
      id: entry.id!,
      title: str(entry.title) || 'Untitled',
      channel: cleanChannel(str(entry.channel || entry.uploader)),
      duration: duration ?? 0,
      thumbnail: videoCover(entry),
      score,
    }
  })
  return ranked.sort((a, b) => b.score - a.score)
}

interface Downloaded {
  file: string
  info: VideoInfo
}

function stemFor(videoId: string): string {
  return crypto.createHash('sha1').update(videoId).digest('hex').slice(0, 24)
}

async function downloadVideo(job: LinkJob, tool: string, h: LinkHost, videoId: string): Promise<Downloaded> {
  const stem = stemFor(videoId)
  const folder = h.dir('downloads')
  fs.mkdirSync(folder, { recursive: true })
  let info: VideoInfo | null = null
  let file = ''
  job.percent = 0
  publishSoon()
  await run(
    job,
    tool,
    [
      '-f',
      AUDIO_FORMAT,
      '--no-playlist',
      '--no-mtime',
      '--no-simulate',
      '--newline',
      '--progress',
      '--progress-template',
      'download:EMBERPCT %(progress._percent_str)s',
      '--print',
      'video:EMBERINFO %(.{id,title,track,artist,artists,creator,album,uploader,channel,duration,release_year,thumbnail,thumbnails,webpage_url})j',
      '--print',
      'after_move:EMBERFILE %(filepath)s',
      '-o',
      path.join(folder, `${stem}.%(ext)s`),
      `https://www.youtube.com/watch?v=${videoId}`,
    ],
    {
      timeout: 15 * 60_000,
      onLine: (line) => {
        if (line.startsWith('EMBERPCT')) {
          const value = Number.parseFloat(line.slice(8).trim())
          if (Number.isFinite(value)) {
            job.percent = Math.round(value)
            publishSoon()
          }
        } else if (line.startsWith('EMBERINFO ')) {
          try {
            info = JSON.parse(line.slice(10)) as VideoInfo
          } catch {
            info = null
          }
        } else if (line.startsWith('EMBERFILE ')) {
          file = line.slice(10).trim()
        }
      },
    },
  )
  if (!file || !fs.existsSync(file)) throw new Error('The download did not finish.')
  return { file, info: info ?? {} }
}

function videoIdOf(video: string): string {
  try {
    return new URL(video).searchParams.get('v') ?? video
  } catch {
    return video
  }
}

async function fetchItem(job: LinkJob, tool: string, item: Item): Promise<string> {
  const h = host
  if (!h) throw new Error('Music is not ready yet.')
  const known = h.findSource(item.source)
  if (known) return known
  let candidates: string[]
  if (item.video) candidates = [videoIdOf(item.video)]
  else {
    const ranked = await rankVideos(job, tool, item)
    candidates = ranked.filter((entry) => entry.score >= 0).slice(0, 3).map((entry) => entry.id)
    if (candidates.length === 0) throw new Error('No matching song was found.')
  }
  let download: Downloaded | null = null
  let used = ''
  for (const [attempt, videoId] of candidates.entries()) {
    if (stopped(job)) throw new Error('Stopped.')
    const result = await downloadVideo(job, tool, h, videoId)
    const length = num(result.info.duration) ?? 0
    const last = attempt === candidates.length - 1
    const wrong = !item.video && item.duration > 0 && length > 0 && Math.abs(length - item.duration) > 12
    if (wrong && !last) {
      fs.rmSync(result.file, { force: true })
      continue
    }
    download = result
    used = videoId
    break
  }
  if (!download) throw new Error('The download did not finish.')
  const { file, info: meta } = download
  const fromVideo = describeVideo(meta)
  const cover = await saveRemoteCover(item.cover ?? videoCover(meta))
  const id = h.trackId(file)
  const title = item.video ? fromVideo.title : item.title || fromVideo.title
  const artist = item.video ? fromVideo.artist : item.artist || fromVideo.artist
  const track: Track = {
    id,
    path: file,
    title,
    artist,
    album: item.album || fromVideo.album || 'Unknown album',
    albumArtist: item.albumArtist || artist,
    track: item.track,
    disc: item.disc,
    year: item.year ?? num(meta.release_year),
    genre: item.genre,
    duration: num(meta.duration) ?? item.duration,
    cover,
    added: Date.now(),
    source: item.video ? str(meta.webpage_url) || item.source : item.source,
    loudness: null,
    version: 0,
  }
  h.addTrack(track)
  if (job.total === 1) job.title = title
  void used
  return id
}

const searchCache = new Map<string, { at: number; results: SearchResult[] }>()

function searchText(input: unknown): string {
  return typeof input === 'string' ? input.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200) : ''
}

function flatDuration(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) return Number(value)
  return 0
}

function readSearch(output: string): SearchResult[] {
  const start = output.indexOf('{')
  const end = output.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('The search could not be read.')
  type FlatEntry = VideoInfo & { url?: string; live_status?: string; view_count?: number }
  const parsed = JSON.parse(output.slice(start, end + 1)) as FlatEntry & { entries?: FlatEntry[] }
  const entries: FlatEntry[] = Array.isArray(parsed.entries) ? parsed.entries : parsed.id ? [parsed] : []
  const seen = new Set<string>()
  const results: SearchResult[] = []
  for (const entry of entries) {
    if (!entry) continue
    const id = youtubeVideoId(str(entry.id)) ?? youtubeVideoId(str(entry.url)) ?? youtubeVideoId(str(entry.webpage_url))
    if (!id || seen.has(id) || entry.live_status === 'is_live' || entry.live_status === 'is_upcoming') continue
    const duration = flatDuration(entry.duration)
    if (duration > 3 * 60 * 60) continue
    seen.add(id)
    results.push({
      id,
      title: str(entry.title) || 'Untitled',
      channel: cleanChannel(str(entry.channel) || str(entry.uploader)),
      duration,
      thumbnail: videoCover(entry) ?? `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      views: num(entry.view_count),
    })
  }
  return results
}

export async function searchOnline(input: unknown): Promise<{ ok: true; results: SearchResult[] } | { ok: false; message: string }> {
  const query = searchText(input)
  if (!query) return { ok: true, results: [] }
  const key = query.toLowerCase()
  const cached = searchCache.get(key)
  if (cached && Date.now() - cached.at < 10 * 60_000) return { ok: true, results: cached.results }
  const job = quietJob()
  try {
    const tool = await ensureBinary(job)
    let results: SearchResult[] = []
    for (let attempt = 0; attempt < 2 && results.length === 0; attempt += 1) {
      try {
        const output = await run(job, tool, ['-J', '--flat-playlist', `ytsearch30:${query}`], { timeout: 60_000 })
        results = readSearch(output)
      } catch (error) {
        if (attempt === 1) throw error
      }
    }
    if (results.length === 0) return { ok: false, message: 'YouTube did not send any results. Try again in a moment.' }
    searchCache.set(key, { at: Date.now(), results })
    if (searchCache.size > 30) searchCache.delete(searchCache.keys().next().value as string)
    return { ok: true, results }
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    return { ok: false, message: !message || message === 'That link could not be read.' ? 'The search could not finish. Check your connection and try again.' : message }
  }
}

export async function findAlternatives(trackId: unknown): Promise<Alternative[]> {
  const h = host
  const track = typeof trackId === 'string' ? h?.getTrack(trackId) : null
  if (!h || !track) return []
  const job = quietJob()
  try {
    const tool = await ensureBinary(job)
    const ranked = await rankVideos(job, tool, { title: track.title, artist: track.artist, album: track.album, duration: track.duration })
    return ranked.slice(0, 8).map((entry) => ({
      id: entry.id,
      title: entry.title,
      channel: entry.channel,
      duration: entry.duration,
      thumbnail: entry.thumbnail,
    }))
  } catch {
    return []
  }
}

export async function replaceTrack(trackId: unknown, videoId: unknown): Promise<boolean> {
  const h = host
  const track = typeof trackId === 'string' ? h?.getTrack(trackId) : null
  if (!h || !track || typeof videoId !== 'string' || !/^[\w-]{6,20}$/.test(videoId)) return false
  const job = quietJob()
  try {
    const tool = await ensureBinary(job)
    const { file, info } = await downloadVideo(job, tool, h, videoId)
    const previous = track.path
    h.updateTrack({
      ...track,
      path: file,
      duration: num(info.duration) ?? track.duration,
      loudness: null,
      version: track.version + 1,
    })
    if (path.resolve(previous) !== path.resolve(file)) h.discardFile(previous)
    return true
  } catch {
    return false
  }
}

function quietJob(): LinkJob {
  return {
    id: `quiet-${crypto.randomBytes(4).toString('hex')}`,
    url: '',
    service: 'youtube',
    kind: 'track',
    title: '',
    phase: 'reading',
    total: 0,
    done: 0,
    failed: 0,
    current: null,
    percent: 0,
    ids: [],
    message: null,
  }
}

function describeVideo(info: VideoInfo): { title: string; artist: string; album: string } {
  const rawTitle = str(info.title)
  const channel = cleanChannel(str(info.channel) || str(info.uploader))
  let artist = str(info.artist) || (Array.isArray(info.artists) ? info.artists.join(', ') : '') || str(info.creator)
  let title = str(info.track)
  if (!title) {
    title = rawTitle
      .replace(/\s*[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|hd|hq|4k|remaster(ed)?|m\/?v|clip)\b[^)\]]*[)\]]/gi, '')
      .replace(/\s*\|.*$/, '')
      .trim()
    const split = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title)
    if (split && !artist) {
      artist = split[1].trim()
      title = split[2].trim()
    } else if (split && normalize(split[1]).includes(normalize(artist.split(',')[0] ?? ''))) {
      title = split[2].trim()
    }
  }
  return { title: title || rawTitle || 'Untitled', artist: artist || channel || 'Unknown artist', album: str(info.album) }
}

function videoCover(info: VideoInfo): string | null {
  const thumbs = (info.thumbnails ?? []).filter((thumb) => typeof thumb.url === 'string' && thumb.url.startsWith('https://'))
  const square = thumbs.filter((thumb) => thumb.width && thumb.width === thumb.height).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]
  if (square?.url) return square.url
  if (str(info.thumbnail).startsWith('https://')) return str(info.thumbnail)
  const id = str(info.id)
  return id && /^[\w-]{6,20}$/.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null
}

async function saveRemoteCover(url: string | null): Promise<string | null> {
  if (!url || !host) return null
  try {
    const response = await net.fetch(url, { headers: { 'User-Agent': BROWSER_UA } })
    if (!response.ok) return null
    const type = response.headers.get('content-type') ?? ''
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('gif') ? 'gif' : 'jpg'
    return host.storeCover(Buffer.from(await response.arrayBuffer()), ext)
  } catch {
    return null
  }
}
