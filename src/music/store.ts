import { useSyncExternalStore } from 'react'
import { EQ_FREQUENCIES, EQ_Q } from '../../shared/eq'
import { DEFAULT_PLAYER, EMPTY_COLLECTIONS, findLink, normalizeGain } from '../../shared/music'
import type {
  Alternative,
  Collections,
  ImportProgress,
  ImportResult,
  LinkJob,
  MiniCommand,
  MiniState,
  PlayerSaved,
  RepeatMode,
  SearchResult,
  Track,
} from '../../shared/music'
import type { Equalizer, MusicApi } from '../../shared/types'

export type MusicScreen = 'playing' | 'songs' | 'albums' | 'artists' | 'queue' | 'insights' | 'favorites' | 'recent' | 'playlists' | 'search'

export type AddMode = 'auto' | 'play' | 'queue' | 'library'

export interface SearchState {
  query: string
  loading: boolean
  results: SearchResult[]
  error: string | null
}

export interface MusicDetail {
  kind: 'album' | 'artist' | 'playlist'
  key: string
}

export type SleepTimer = { kind: 'time'; endsAt: number } | { kind: 'track' } | null

export interface MusicState {
  ready: boolean
  base: string
  tracks: Track[]
  byId: Map<string, Track>
  queue: string[]
  original: string[] | null
  index: number
  playing: boolean
  buffering: boolean
  position: number
  duration: number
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
  progress: ImportProgress | null
  links: LinkJob[]
  collections: Collections
  sleep: SleepTimer
  picker: string[] | null
  fixing: string | null
  miniOpen: boolean
  search: SearchState
  notice: string | null
  screen: MusicScreen
  detail: MusicDetail | null
}

const INITIAL: MusicState = {
  ready: false,
  base: '',
  tracks: [],
  byId: new Map(),
  queue: [],
  original: null,
  index: -1,
  playing: false,
  buffering: false,
  position: 0,
  duration: 0,
  volume: DEFAULT_PLAYER.volume,
  muted: false,
  shuffle: false,
  repeat: 'off',
  rate: 1,
  keepPitch: true,
  lyricsOnline: false,
  crossfade: 0,
  normalize: true,
  visualizer: true,
  progress: null,
  links: [],
  collections: EMPTY_COLLECTIONS,
  sleep: null,
  picker: null,
  fixing: null,
  miniOpen: false,
  search: { query: '', loading: false, results: [], error: null },
  notice: null,
  screen: 'songs',
  detail: null,
}

interface Deck {
  audio: HTMLAudioElement
  id: string | null
  version: number
  gain: GainNode | null
  level: number
}

interface Graph {
  context: AudioContext
  input: GainNode
  filters: BiquadFilterNode[]
  limiter: DynamicsCompressorNode
  analyser: AnalyserNode
}

const GAPLESS_OVERLAP = 0.12

function shuffled<T>(items: T[]): T[] {
  const copy = [...items]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[copy[index], copy[swap]] = [copy[swap], copy[index]]
  }
  return copy
}

export function albumKey(track: Track): string {
  return `${track.albumArtist.toLowerCase()}\u0000${track.album.toLowerCase()}`
}

export function coverUrl(base: string, cover: string | null): string | null {
  return base && cover ? `${base}/cover/${cover}` : null
}

function measureLoudness(buffer: AudioBuffer): number | null {
  const block = Math.floor(buffer.sampleRate * 0.4)
  if (block < 100 || buffer.length < block * 2) return null
  const channels = Array.from({ length: buffer.numberOfChannels }, (_unused, channel) => buffer.getChannelData(channel))
  const energies: number[] = []
  for (let start = 0; start + block <= buffer.length; start += block) {
    let sum = 0
    let count = 0
    for (const data of channels) {
      for (let at = start; at < start + block; at += 2) {
        sum += data[at] * data[at]
        count += 1
      }
    }
    energies.push(sum / count)
  }
  const audible = energies.filter((value) => value > 1e-5)
  if (audible.length === 0) return null
  const mean = audible.reduce((total, value) => total + value, 0) / audible.length
  const kept = audible.filter((value) => value > mean * 0.1)
  const final = kept.reduce((total, value) => total + value, 0) / Math.max(1, kept.length)
  const decibels = 10 * Math.log10(final)
  return Number.isFinite(decibels) && decibels < 0 && decibels > -70 ? decibels : null
}

class MusicStore {
  private state: MusicState = INITIAL
  private snapshot = INITIAL
  private counted = false
  getSnapshot = () => this.snapshot
  private listeners = new Set<() => void>()
  private api: MusicApi | null = null
  private decks: Deck[] = []
  private activeDeck = 0
  private fading: Deck | null = null
  private fadeTimer = 0
  private pendingSeek: number | null = null
  private failures = 0
  private saveTimer = 0
  private lastSavedPosition = 0
  private noticeTimer = 0
  private graph: Graph | null = null
  private eq: Equalizer | null = null
  private following = new Map<string, { seen: Set<string>; mode: AddMode }>()
  private searchToken = 0
  private measuring = new Set<string>()
  private prepFailed: string | null = null
  private miniTimer = 0
  private sleepTimer = 0
  private sleepArm = 0
  private playbackTimer = 0
  private sleeping = false

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = () => this.state

  private set(patch: Partial<MusicState>) {
    this.state = { ...this.state, ...patch }
    // Only progress controls subscribe to the playback clock.
    if (!('position' in patch) || Object.keys(patch).length > 1) this.snapshot = this.state
    for (const listener of this.listeners) listener()
    if (this.state.miniOpen) this.queueMini()
  }

  private get audio(): HTMLAudioElement | null {
    return this.decks[this.activeDeck]?.audio ?? null
  }

  private get deck(): Deck | null {
    return this.decks[this.activeDeck] ?? null
  }

  private get idle(): Deck | null {
    return this.decks[1 - this.activeDeck] ?? null
  }

  current(): Track | null {
    const id = this.state.queue[this.state.index]
    return id ? (this.state.byId.get(id) ?? null) : null
  }

  currentTime(): number {
    return this.audio?.currentTime ?? this.state.position
  }

  analyser(): AnalyserNode | null {
    return this.graph?.analyser ?? null
  }

  async init(api: MusicApi) {
    if (this.api) return
    this.api = api
    this.decks = [this.createDeck(), this.createDeck()]
    api.onLibrary((tracks) => this.setLibrary(tracks))
    api.onProgress((progress) => this.set({ progress: progress.running ? { ...progress } : null }))
    api.onLinks((jobs) => this.setLinks(jobs))
    api.mini.onVisible((visible) => {
      this.set({ miniOpen: visible })
      if (visible) this.pushMini()
    })
    api.mini.onCommand((command) => this.miniCommand(command))
    const init = await api.init()
    if (!init) return
    const byId = new Map(init.tracks.map((track) => [track.id, track]))
    const saved = init.player
    const queue = saved.queue.filter((id) => byId.has(id))
    const currentId = saved.queue[saved.index]
    const index = currentId && byId.has(currentId) ? saved.queue.slice(0, saved.index).filter(id => byId.has(id)).length : -1
    this.set({
      ready: true,
      base: init.base,
      tracks: init.tracks,
      byId,
      links: init.links,
      collections: this.prune(init.collections, byId),
      queue,
      original: saved.original ? saved.original.filter((id) => byId.has(id)) : null,
      index: index === -1 && queue.length > 0 ? 0 : index,
      volume: saved.volume,
      muted: saved.muted,
      shuffle: saved.shuffle,
      repeat: saved.repeat,
      rate: saved.rate,
      keepPitch: saved.keepPitch,
      lyricsOnline: saved.lyricsOnline,
      crossfade: saved.crossfade,
      normalize: saved.normalize,
      visualizer: saved.visualizer,
      position: index === -1 ? 0 : saved.position,
      screen: init.tracks.length > 0 && index !== -1 ? 'playing' : 'songs',
    })
    this.applyVolume()
    this.applyRate()
    const track = this.current()
    if (track) this.load(track, false, index === -1 ? 0 : saved.position)
    this.installMediaSession()
  }

  private createDeck(): Deck {
    const audio = new Audio()
    audio.crossOrigin = 'anonymous'
    audio.preload = 'auto'
    this.bindAudio(audio)
    return { audio, id: null, version: 0, gain: null, level: 1 }
  }

  private isActive(audio: HTMLAudioElement): boolean {
    return audio === this.audio
  }

  private bindAudio(audio: HTMLAudioElement) {
    audio.addEventListener('play', () => {
      if (!this.isActive(audio)) return
      this.set({ playing: true })
      this.syncPlaybackTimer()
    })
    audio.addEventListener('pause', () => {
      if (!this.isActive(audio)) return
      this.set({ playing: false })
      this.syncPlaybackTimer()
      this.save()
    })
    audio.addEventListener('waiting', () => {
      if (this.isActive(audio)) this.set({ buffering: true })
    })
    audio.addEventListener('playing', () => {
      if (!this.isActive(audio)) return
      this.failures = 0
      this.set({ buffering: false, playing: true })
      const track = this.current()
      if (track && !this.counted && this.deck?.id === track.id) {
        this.counted = true
        this.recordRecent(track.id)
      }
      if (track) this.measure(track)
    })
    audio.addEventListener('loadedmetadata', () => {
      if (!this.isActive(audio)) return
      if (this.pendingSeek !== null) {
        audio.currentTime = Math.min(this.pendingSeek, Math.max(0, audio.duration - 1))
        this.pendingSeek = null
      }
      this.set({ duration: Number.isFinite(audio.duration) ? audio.duration : 0 })
      this.updatePosition()
    })
    audio.addEventListener('timeupdate', () => {
      if (!this.isActive(audio)) return
      const time = audio.currentTime
      if (Math.abs(time - this.state.position) >= 0.25) this.set({ position: time })
      if (Math.abs(time - this.lastSavedPosition) > 5) this.save()
    })
    audio.addEventListener('ratechange', () => {
      if (this.isActive(audio)) this.updatePosition()
    })
    audio.addEventListener('ended', () => {
      if (this.isActive(audio)) this.handleEnded()
    })
    audio.addEventListener('error', () => {
      if (this.isActive(audio)) this.handleError()
      else {
        const deck = this.decks.find((item) => item.audio === audio)
        if (deck && deck.id && deck !== this.fading) {
          this.prepFailed = deck.id
          this.resetDeck(deck)
        }
      }
    })
  }

  private resetDeck(deck: Deck) {
    deck.audio.pause()
    deck.audio.removeAttribute('src')
    deck.audio.load()
    deck.id = null
  }

  private setLibrary(tracks: Track[]) {
    const byId = new Map(tracks.map((track) => [track.id, track]))
    const currentId = this.state.queue[this.state.index]
    const queue = this.state.queue.filter((id) => byId.has(id))
    let index = currentId && byId.has(currentId) ? this.state.queue.slice(0, this.state.index).filter(id => byId.has(id)).length : -1
    const deck = this.deck
    if (currentId && index === -1) {
      this.cancelTransition()
      if (deck) this.resetDeck(deck)
      index = queue.length > 0 ? Math.min(this.state.index, queue.length - 1) : -1
    }
    const idle = this.idle
    if (idle?.id && !byId.has(idle.id)) this.resetDeck(idle)
    const collections = this.prune(this.state.collections, byId)
    const pruned = collections !== this.state.collections
    this.set({
      tracks,
      byId,
      queue,
      collections,
      original: this.state.original ? this.state.original.filter((id) => byId.has(id)) : null,
      index,
    })
    if (pruned) this.saveCollections()
    const track = this.current()
    if (track && deck && (deck.id !== track.id || deck.version !== track.version)) {
      const wasPlaying = !!this.audio && !this.audio.paused && deck.id === track.id
      this.load(track, wasPlaying, 0)
    } else if (track) this.applyLevels()
    this.syncFollows()
    this.save()
  }

  private prune(collections: Collections, byId: Map<string, Track>): Collections {
    const keep = (id: string) => byId.has(id)
    const playlists = collections.playlists.map((list) => {
      const ids = list.ids.filter(keep)
      return ids.length === list.ids.length ? list : { ...list, ids }
    })
    const favorites = collections.favorites.filter(keep)
    const recent = collections.recent.filter(keep)
    const offsets = Object.fromEntries(Object.entries(collections.offsets).filter(([id]) => keep(id)))
    const plays = Object.fromEntries(Object.entries(collections.plays).filter(([id]) => keep(id)))
    const same =
      Object.keys(plays).length === Object.keys(collections.plays).length &&
      playlists.every((list, at) => list === collections.playlists[at]) &&
      favorites.length === collections.favorites.length &&
      recent.length === collections.recent.length &&
      Object.keys(offsets).length === Object.keys(collections.offsets).length
    return same ? collections : { ...collections, playlists, favorites, recent, offsets, plays }
  }

  private levelFor(track: Track | null): number {
    return this.state.normalize && track ? normalizeGain(track.loudness) : 1
  }

  private setLevel(deck: Deck, level: number, seconds = 0, shape: 'in' | 'out' | 'line' = 'line') {
    deck.level = level
    const graph = this.graph
    if (!graph || !deck.gain) {
      if (shape !== 'out') deck.audio.volume = Math.min(1, this.state.volume * level)
      return
    }
    const param = deck.gain.gain
    const now = graph.context.currentTime
    const start = param.value
    param.cancelScheduledValues(now)
    if (seconds <= 0.01) {
      param.setValueAtTime(level, now)
      return
    }
    const steps = 48
    const curve = new Float32Array(steps)
    for (let step = 0; step < steps; step += 1) {
      const progress = step / (steps - 1)
      curve[step] =
        shape === 'in'
          ? start + (level - start) * Math.sin((progress * Math.PI) / 2)
          : shape === 'out'
            ? level + (start - level) * Math.cos((progress * Math.PI) / 2)
            : start + (level - start) * progress
    }
    param.setValueAtTime(start, now)
    param.setValueCurveAtTime(curve, now, seconds)
  }

  private applyLevels() {
    const deck = this.deck
    if (!deck || deck === this.fading || this.sleeping) return
    const level = this.levelFor(this.current())
    if (Math.abs(level - deck.level) < 0.001) return
    this.setLevel(deck, level, 0.25)
    this.refreshLimiter()
  }

  private refreshLimiter() {
    const graph = this.graph
    if (!graph) return
    const on = !!this.eq?.enabled || this.state.normalize
    graph.limiter.threshold.value = on ? -1 : 0
    graph.limiter.ratio.value = on ? 20 : 1
  }

  private attach(deck: Deck, track: Track) {
    deck.id = track.id
    deck.version = track.version
    deck.audio.src = `${this.state.base}/track/${track.id}?v=${track.version}`
    deck.audio.load()
  }

  private load(track: Track, autoplay: boolean, position = 0) {
    if (this.decks.length === 0 || !this.state.base) return
    this.cancelSleepFade()
    this.cancelTransition()
    this.counted = false
    this.pendingSeek = position > 0 ? position : null
    let target = this.deck!
    const idle = this.idle!
    if (position === 0 && idle.id === track.id && idle.version === track.version && idle.audio.readyState >= 2) {
      const old = target
      this.activeDeck = 1 - this.activeDeck
      target = idle
      this.resetDeck(old)
      old.audio.currentTime = 0
    } else if (target.id !== track.id || target.version !== track.version) {
      this.attach(target, track)
    } else {
      target.audio.currentTime = position
      this.pendingSeek = null
    }
    this.applyRate()
    this.setLevel(target, this.levelFor(track), 0)
    this.refreshLimiter()
    if (!autoplay) target.audio.pause()
    this.set({
      position,
      duration: Number.isFinite(target.audio.duration) && target.audio.duration > 0 ? target.audio.duration : track.duration,
      buffering: autoplay && target.audio.readyState < 3,
      ...(autoplay ? {} : { playing: false }),
    })
    this.updateMetadata(track)
    if (autoplay) {
      void this.startAudio()
    }
  }

  private async startAudio() {
    const audio = this.audio
    if (!audio) return
    this.ensureGraph()
    if (this.graph && this.graph.context.state !== 'running') await this.graph.context.resume().catch(() => {})
    try {
      await audio.play()
    } catch {
      this.set({ playing: false, buffering: false })
    }
  }

  private nextIndex(): number | null {
    const { index, queue, repeat } = this.state
    if (repeat === 'one' || index < 0) return null
    if (index < queue.length - 1) return index + 1
    if (repeat === 'all' && queue.length > 1) return 0
    return null
  }

  private prepare(index: number) {
    const idle = this.idle
    const id = this.state.queue[index]
    const track = id ? this.state.byId.get(id) : undefined
    if (!idle || !track || this.prepFailed === track.id) return
    if (idle === this.fading) return
    if (idle.id === track.id && idle.version === track.version) return
    this.attach(idle, track)
  }

  private syncPlaybackTimer() {
    const playing = !!this.audio && !this.audio.paused
    if (playing && !this.playbackTimer) this.playbackTimer = window.setInterval(() => this.tick(), 80)
    if (!playing && this.playbackTimer) {
      window.clearInterval(this.playbackTimer)
      this.playbackTimer = 0
    }
  }

  private tick() {
    const audio = this.audio
    if (!audio || audio.paused || this.sleeping || !Number.isFinite(audio.duration) || audio.duration <= 0) return
    if (this.state.sleep?.kind === 'track') return
    const next = this.nextIndex()
    if (next === null) return
    this.prepare(next)
    const fade = this.state.crossfade > 0 ? Math.min(this.state.crossfade, audio.duration / 3) : GAPLESS_OVERLAP
    const remaining = audio.duration - audio.currentTime
    if (remaining > fade + 0.03) return
    const id = this.state.queue[next]
    const track = id ? this.state.byId.get(id) : undefined
    const idle = this.idle
    if (!track || !idle || idle.id !== track.id || idle.audio.readyState < 3) return
    this.beginTransition(next, track, fade)
  }

  private beginTransition(next: number, track: Track, seconds: number) {
    const outgoing = this.deck
    const incoming = this.idle
    if (!outgoing || !incoming) return
    this.cancelTransition()
    this.activeDeck = 1 - this.activeDeck
    this.fading = outgoing
    this.pendingSeek = null
    incoming.audio.currentTime = 0
    this.setLevel(incoming, 0, 0)
    this.setLevel(incoming, this.levelFor(track), seconds, 'in')
    this.setLevel(outgoing, 0, seconds, 'out')
    this.applyRate()
    this.set({
      index: next,
      position: 0,
      duration: Number.isFinite(incoming.audio.duration) ? incoming.audio.duration : track.duration,
      playing: true,
    })
    this.updateMetadata(track)
    this.counted = false
    void incoming.audio.play().catch(() => this.set({ playing: false }))
    this.fadeTimer = window.setTimeout(() => this.cancelTransition(), seconds * 1000 + 150)
    this.save()
  }

  private cancelTransition() {
    window.clearTimeout(this.fadeTimer)
    const deck = this.fading
    if (!deck) return
    this.fading = null
    this.resetDeck(deck)
    this.setLevel(deck, 0, 0)
  }

  private handleEnded() {
    if (this.sleeping) {
      this.sleeping = false
      window.clearTimeout(this.sleepTimer)
      this.set({ playing: false, position: 0, sleep: null })
      this.flash('Sleep timer stopped the music.')
      return
    }
    const { repeat, index, queue } = this.state
    if (this.state.sleep?.kind === 'track') {
      this.set({ sleep: null })
      this.flash('Sleep timer stopped the music.')
      if (index < queue.length - 1) this.jump(index + 1, false)
      else this.set({ playing: false, position: 0 })
      return
    }
    this.counted = false
    if (repeat === 'one') {
      this.seek(0)
      void this.startAudio()
      return
    }
    if (index < queue.length - 1) {
      this.jump(index + 1, true)
      return
    }
    if (repeat === 'all' && queue.length > 0) {
      this.jump(0, true)
      return
    }
    this.set({ playing: false, position: 0 })
    if (this.audio) this.audio.currentTime = 0
    this.save()
  }

  private handleError() {
    if (!this.audio?.getAttribute('src')) return
    const track = this.current()
    this.failures += 1
    this.flash(track ? `Could not play ${track.title}. The file may have moved.` : 'Could not play that file.')
    if (this.failures >= Math.min(5, this.state.queue.length)) {
      this.set({ playing: false, buffering: false })
      return
    }
    if (this.state.index < this.state.queue.length - 1) this.jump(this.state.index + 1, true)
    else this.set({ playing: false, buffering: false })
  }

  private flash(message: string) {
    window.clearTimeout(this.noticeTimer)
    this.set({ notice: message })
    this.noticeTimer = window.setTimeout(() => this.set({ notice: null }), 5000)
  }

  notify(message: string) {
    this.flash(message)
  }

  private jump(index: number, autoplay: boolean) {
    const id = this.state.queue[index]
    const track = id ? this.state.byId.get(id) : undefined
    if (!track) return
    this.set({ index })
    this.load(track, autoplay)
    this.save()
  }

  playList(ids: string[], start = 0, forceShuffle = false) {
    const list = ids.filter((id) => this.state.byId.has(id))
    if (list.length === 0) return
    const shuffle = forceShuffle || this.state.shuffle
    const first = Math.max(0, Math.min(start, list.length - 1))
    if (shuffle) {
      const pick = forceShuffle && start === 0 ? Math.floor(Math.random() * list.length) : first
      const rest = shuffled(list.filter((_, at) => at !== pick))
      this.set({ queue: [list[pick], ...rest], original: list, index: 0, shuffle: true })
    } else {
      this.set({ queue: list, original: null, index: first })
    }
    const track = this.current()
    if (track) this.load(track, true)
    this.save()
  }

  playNext(ids: string[]) {
    const list = ids.filter((id) => this.state.byId.has(id))
    if (list.length === 0) return
    if (this.state.index === -1) {
      this.playList(list)
      return
    }
    const queue = [...this.state.queue]
    queue.splice(this.state.index + 1, 0, ...list)
    const original = this.state.original ? [...this.state.original, ...list] : null
    this.set({ queue, original })
    this.flash(list.length === 1 ? 'Playing next.' : `${list.length} songs play next.`)
    this.save()
  }

  addToQueue(ids: string[]) {
    const list = ids.filter((id) => this.state.byId.has(id))
    if (list.length === 0) return
    if (this.state.index === -1) {
      this.playList(list)
      return
    }
    const original = this.state.original ? [...this.state.original, ...list] : null
    this.set({ queue: [...this.state.queue, ...list], original })
    this.flash(list.length === 1 ? 'Added to the queue.' : `Added ${list.length} songs to the queue.`)
    this.save()
  }

  playAt(index: number) {
    this.jump(index, true)
  }

  removeAt(index: number) {
    if (index === this.state.index || index < 0 || index >= this.state.queue.length) return
    const queue = [...this.state.queue]
    const [removed] = queue.splice(index, 1)
    const original = this.state.original ? this.state.original.filter((id, at, all) => id !== removed || all.indexOf(id) !== at) : null
    this.set({ queue, original, index: index < this.state.index ? this.state.index - 1 : this.state.index })
    this.save()
  }

  move(from: number, to: number) {
    const { queue, index } = this.state
    if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return
    const next = [...queue]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    let current = index
    if (from === index) current = to
    else if (from < index && to >= index) current -= 1
    else if (from > index && to <= index) current += 1
    this.set({ queue: next, index: current })
    this.save()
  }

  clearUpcoming() {
    const current = this.state.queue[this.state.index]
    this.set({ queue: current ? [current] : [], original: null, index: current ? 0 : -1 })
    this.save()
  }

  toggle() {
    const audio = this.audio
    const deck = this.deck
    if (!audio || !deck) return
    if (!this.current()) {
      if (this.state.tracks.length > 0) this.playList(this.state.tracks.map((track) => track.id))
      return
    }
    if (audio.paused) {
      if (deck.id !== this.current()?.id) {
        const track = this.current()
        if (track) this.load(track, true, this.state.position)
        return
      }
      this.cancelSleepFade()
      void this.startAudio()
    } else audio.pause()
  }

  next() {
    const { index, queue, repeat } = this.state
    if (queue.length === 0) return
    if (index < queue.length - 1) this.jump(index + 1, true)
    else if (repeat === 'all') this.jump(0, true)
  }

  previous() {
    if (this.currentTime() > 3 || this.state.index <= 0) {
      this.seek(0)
      return
    }
    this.jump(this.state.index - 1, !!this.audio && !this.audio.paused)
  }

  seek(seconds: number) {
    const audio = this.audio
    if (!audio) return
    const target = Math.max(0, Math.min(seconds, (Number.isFinite(audio.duration) ? audio.duration : this.state.duration) || 0))
    if (audio.readyState === 0) this.pendingSeek = target
    else audio.currentTime = target
    this.set({ position: target })
    this.updatePosition()
  }

  private applyVolume() {
    for (const deck of this.decks) {
      deck.audio.muted = this.state.muted
      deck.audio.volume = this.graph ? this.state.volume : Math.min(1, this.state.volume * deck.level)
    }
  }

  setVolume(volume: number) {
    const value = Math.max(0, Math.min(1, volume))
    this.set({ volume: value, muted: value === 0 })
    this.applyVolume()
    this.save()
  }

  toggleMute() {
    const muted = !this.state.muted
    if (!muted && this.state.volume === 0) this.setVolume(0.5)
    this.set({ muted })
    this.applyVolume()
    this.save()
  }

  toggleShuffle() {
    const { shuffle, queue, index, original } = this.state
    const currentId = queue[index]
    if (!shuffle) {
      const rest = shuffled(queue.filter((_id, at) => at !== index))
      this.set({ shuffle: true, original: queue, queue: currentId ? [currentId, ...rest] : rest, index: currentId ? 0 : -1 })
    } else {
      const restored = original && original.length > 0 ? original : queue
      this.set({ shuffle: false, original: null, queue: restored, index: currentId ? restored.indexOf(currentId) : -1 })
    }
    this.save()
  }

  cycleRepeat() {
    const order: RepeatMode[] = ['off', 'all', 'one']
    this.set({ repeat: order[(order.indexOf(this.state.repeat) + 1) % order.length] })
    this.save()
  }

  setRate(rate: number) {
    this.set({ rate: Math.max(0.5, Math.min(2, rate)) })
    this.applyRate()
    this.save()
  }

  setKeepPitch(keepPitch: boolean) {
    this.set({ keepPitch })
    this.applyRate()
    this.save()
  }

  setLyricsOnline(lyricsOnline: boolean) {
    this.set({ lyricsOnline })
    this.save()
  }

  setCrossfade(seconds: number) {
    this.set({ crossfade: Math.max(0, Math.min(12, Math.round(seconds))) })
    this.save()
  }

  setNormalize(normalize: boolean) {
    this.set({ normalize })
    this.refreshLimiter()
    this.applyLevels()
    const track = this.current()
    if (track) this.measure(track)
    this.save()
  }

  setVisualizer(visualizer: boolean) {
    this.set({ visualizer })
    this.save()
  }

  show(screen: MusicScreen, detail: MusicDetail | null = null) {
    this.set({ screen, detail })
  }

  async pick(kind: 'files' | 'folder') {
    if (!this.api) return
    this.report(await this.api.pick(kind))
  }

  async importFiles(files: File[]) {
    if (!this.api) return
    const paths = this.api.pathsForFiles(files)
    if (paths.length === 0) return
    this.report(await this.api.importPaths(paths))
  }

  private report(result: ImportResult | null) {
    if (!result) return
    const parts: string[] = []
    if (result.added > 0) parts.push(`Added ${result.added === 1 ? '1 song' : `${result.added.toLocaleString()} songs`}.`)
    if (result.skipped > 0) parts.push(`${result.skipped.toLocaleString()} already in your library.`)
    if (result.failed > 0) parts.push(`${result.failed.toLocaleString()} could not be read.`)
    this.flash(parts.join(' ') || 'No audio files found there.')
  }

  async addLink(input: string, mode: AddMode = 'auto'): Promise<boolean> {
    if (!this.api) return false
    const url = findLink(input) ?? input.trim()
    if (!url) return false
    const result = await this.api.addLink(url)
    if (!result.ok) {
      this.flash(result.message)
      return false
    }
    if (!this.following.has(result.id)) this.following.set(result.id, { seen: new Set(), mode })
    return true
  }

  async search(query: string) {
    const clean = query.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim()
    this.set({ screen: 'search', detail: null })
    if (!clean || !this.api) {
      this.set({ search: { query: clean, loading: false, results: [], error: null } })
      return
    }
    const token = ++this.searchToken
    this.set({ search: { query: clean, loading: true, results: this.state.search.query === clean ? this.state.search.results : [], error: null } })
    let found: Awaited<ReturnType<MusicApi['search']>>
    try {
      found = await this.api.search(clean)
    } catch {
      found = { ok: false, message: 'Search is not available in this window. Restart Ember and try again.' }
    }
    if (token !== this.searchToken) return
    if (found.ok) this.set({ search: { query: clean, loading: false, results: found.results, error: null } })
    else this.set({ search: { query: clean, loading: false, results: [], error: found.message } })
  }

  addResult(result: SearchResult, mode: AddMode) {
    return this.addLink(`https://www.youtube.com/watch?v=${result.id}`, mode)
  }

  stopLink(id: string) {
    this.api?.stopLink(id)
  }

  dismissLinks() {
    this.api?.dismissLinks()
  }

  private setLinks(jobs: LinkJob[]) {
    this.set({ links: jobs })
    this.syncFollows()
  }

  private syncFollows() {
    for (const job of this.state.links) {
      const follow = this.following.get(job.id)
      if (!follow) continue
      const handled = follow.seen
      const fresh = job.ids.filter((id) => !handled.has(id) && this.state.byId.has(id))
      if (fresh.length > 0) {
        const first = handled.size === 0
        for (const id of fresh) handled.add(id)
        const idle = !this.state.playing && !this.state.buffering
        if (follow.mode === 'library') {
          // Only the library changes.
        } else if (follow.mode === 'play' && first) {
          this.playList([fresh[0]!])
          this.appendQuietly(fresh.slice(1))
        } else if (follow.mode === 'queue') {
          if (idle && this.state.index === -1) {
            this.playList([fresh[0]!])
            this.appendQuietly(fresh.slice(1))
          } else this.appendQuietly(fresh)
        } else if (idle && first) {
          this.playList([fresh[0]!])
          this.appendQuietly(fresh.slice(1))
        } else this.appendQuietly(fresh)
      }
      if (job.phase === 'done' || job.phase === 'failed' || job.phase === 'stopped') {
        if (job.phase === 'done' && job.ids.some((id) => !handled.has(id))) continue
        this.following.delete(job.id)
        if (job.phase === 'failed' && job.message) this.flash(job.message)
        else if (job.phase === 'done') {
          if (job.kind === 'playlist' && job.ids.length > 1) {
            this.createPlaylist(job.title, job.ids)
            this.flash(`Saved the playlist "${job.title}" with ${job.ids.length} songs.`)
          } else this.flash(job.ids.length === 1 ? `Added "${job.title}".` : `Added ${job.ids.length} songs from "${job.title}".`)
        }
      }
    }
  }

  private appendQuietly(ids: string[]) {
    const upcoming = new Set(this.state.queue.slice(this.state.index + 1))
    const list = ids.filter((id) => this.state.byId.has(id) && !upcoming.has(id))
    if (list.length === 0) return
    const original = this.state.original ? [...this.state.original, ...list] : null
    this.set({ queue: [...this.state.queue, ...list], original })
    this.save()
  }

  remove(ids: string[]) {
    this.api?.remove(ids)
  }

  reveal(id: string) {
    this.api?.show(id)
  }

  lyrics(id: string, online: boolean) {
    return this.api ? this.api.lyrics(id, online) : Promise.resolve(null)
  }

  alternatives(id: string): Promise<Alternative[]> {
    return this.api ? this.api.alternatives(id) : Promise.resolve([])
  }

  async replaceWith(id: string, video: string): Promise<boolean> {
    if (!this.api) return false
    const ok = await this.api.replace(id, video)
    this.flash(ok ? 'Swapped in the new version.' : 'That version could not be downloaded.')
    return ok
  }

  openFix(id: string | null) {
    this.set({ fixing: id })
  }

  openPicker(ids: string[] | null) {
    this.set({ picker: ids && ids.length > 0 ? ids : null })
  }

  // Collections

  private updateCollections(next: Collections) {
    this.set({ collections: next })
    this.saveCollections()
  }

  private saveCollections() {
    this.api?.saveCollections(this.state.collections)
  }

  createPlaylist(name: string, ids: string[] = []): string {
    const bytes = new Uint8Array(8)
    crypto.getRandomValues(bytes)
    const id = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 80) || 'New playlist'
    const unique = ids.filter((item, at) => this.state.byId.has(item) && ids.indexOf(item) === at)
    this.updateCollections({
      ...this.state.collections,
      playlists: [...this.state.collections.playlists, { id, name: clean, ids: unique, created: Date.now() }],
    })
    return id
  }

  renamePlaylist(id: string, name: string) {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!clean) return
    this.updateCollections({
      ...this.state.collections,
      playlists: this.state.collections.playlists.map((list) => (list.id === id ? { ...list, name: clean } : list)),
    })
  }

  deletePlaylist(id: string) {
    this.updateCollections({ ...this.state.collections, playlists: this.state.collections.playlists.filter((list) => list.id !== id) })
  }

  addToPlaylist(id: string, ids: string[]) {
    let added = 0
    const playlists = this.state.collections.playlists.map((list) => {
      if (list.id !== id) return list
      const fresh = ids.filter((item, at) => this.state.byId.has(item) && ids.indexOf(item) === at && !list.ids.includes(item))
      added = fresh.length
      return fresh.length > 0 ? { ...list, ids: [...list.ids, ...fresh] } : list
    })
    this.updateCollections({ ...this.state.collections, playlists })
    const name = this.state.collections.playlists.find((list) => list.id === id)?.name ?? 'the playlist'
    this.flash(added > 0 ? `Added ${added === 1 ? '1 song' : `${added} songs`} to ${name}.` : `Already in ${name}.`)
  }

  removeFromPlaylist(id: string, trackId: string) {
    this.updateCollections({
      ...this.state.collections,
      playlists: this.state.collections.playlists.map((list) => (list.id === id ? { ...list, ids: list.ids.filter((item) => item !== trackId) } : list)),
    })
  }

  toggleFavorite(id: string) {
    const favorites = this.state.collections.favorites
    const next = favorites.includes(id) ? favorites.filter((item) => item !== id) : [id, ...favorites]
    this.updateCollections({ ...this.state.collections, favorites: next })
  }

  private recordRecent(id: string) {
    const recent = [id, ...this.state.collections.recent.filter((item) => item !== id)].slice(0, 100)
    const { plays, privateListening } = this.state.collections
    if (privateListening) return
    this.updateCollections({ ...this.state.collections, recent, plays: { ...plays, [id]: (plays[id] ?? 0) + 1 } })
  }

  setPrivateListening(privateListening: boolean) {
    this.updateCollections({ ...this.state.collections, privateListening })
  }

  clearListening() {
    this.updateCollections({ ...this.state.collections, recent: [], plays: {} })
  }

  saveProfile(name: string, eq?: Equalizer) {
    const profiles = this.state.collections.profiles.filter(p => p.name !== name)
    if (eq) profiles.unshift({ name, eq: { ...eq, enabled: true } })
    this.updateCollections({ ...this.state.collections, profiles })
  }

  lyricOffset(id: string): number {
    return this.state.collections.offsets[id] ?? 0
  }

  setLyricOffset(id: string, value: number) {
    const offsets = { ...this.state.collections.offsets }
    const rounded = Math.max(-10, Math.min(10, Math.round(value * 100) / 100))
    if (rounded === 0) delete offsets[id]
    else offsets[id] = rounded
    this.updateCollections({ ...this.state.collections, offsets })
  }

  // Sleep timer

  setSleep(spec: { minutes: number } | 'track' | null) {
    this.cancelSleepFade()
    window.clearTimeout(this.sleepArm)
    if (spec === null) {
      this.set({ sleep: null })
      return
    }
    if (spec === 'track') this.set({ sleep: { kind: 'track' } })
    else this.set({ sleep: { kind: 'time', endsAt: Date.now() + spec.minutes * 60_000 } })
    this.armSleep()
    this.flash(spec === 'track' ? 'Music stops after this song.' : `Music stops in ${spec.minutes} minutes.`)
  }

  private armSleep() {
    window.clearTimeout(this.sleepArm)
    const sleep = this.state.sleep
    if (!sleep || sleep.kind !== 'time') return
    this.sleepArm = window.setTimeout(() => this.checkSleep(), Math.max(0, sleep.endsAt - Date.now()))
  }

  private cancelSleepFade() {
    window.clearTimeout(this.sleepTimer)
    if (!this.sleeping) return
    this.sleeping = false
    const deck = this.deck
    if (deck) this.setLevel(deck, this.levelFor(this.current()), 0.2)
  }

  private checkSleep() {
    const sleep = this.state.sleep
    if (!sleep || sleep.kind !== 'time' || this.sleeping) return
    if (Date.now() < sleep.endsAt) {
      this.armSleep()
      return
    }
    const deck = this.deck
    const audio = this.audio
    this.set({ sleep: null })
    if (!deck || !audio || audio.paused) return
    this.sleeping = true
    this.setLevel(deck, 0, 6, 'out')
    this.sleepTimer = window.setTimeout(() => {
      if (!this.sleeping) return
      this.sleeping = false
      audio.pause()
      this.setLevel(deck, this.levelFor(this.current()), 0)
      this.flash('Sleep timer stopped the music.')
    }, 6200)
  }

  // Loudness

  private measure(track: Track) {
    if (!this.api || !this.state.normalize || track.loudness !== null || this.measuring.has(track.id)) return
    if (!this.state.playing || track.duration > 1500 || !this.state.base) return
    this.measuring.add(track.id)
    const api = this.api
    const run = () => void (async () => {
      try {
        const active = () => this.state.playing && this.state.normalize && this.current()?.id === track.id
        if (!active()) {
          this.measuring.delete(track.id)
          return
        }
        const limit = 90 * 1024 * 1024
        const response = await fetch(`${this.state.base}/track/${track.id}?v=${track.version}`)
        if (!response.ok || Number(response.headers.get('content-length')) > limit) {
          await response.body?.cancel()
          return
        }
        const data = await response.arrayBuffer()
        if (data.byteLength > limit) return
        if (!active()) {
          this.measuring.delete(track.id)
          return
        }
        const context = new OfflineAudioContext(1, 1, 22050)
        const decoded = await context.decodeAudioData(data)
        const value = measureLoudness(decoded)
        if (value !== null) api.setLoudness(track.id, value)
      } catch {
        // A file that will not decode just plays at its natural level.
      }
    })()
    window.requestIdleCallback(run, { timeout: 5000 })
  }

  // Equalizer and analyser graph

  setEqualizer(eq: Equalizer) {
    this.eq = eq
    if (eq.enabled) this.ensureGraph()
    const graph = this.graph
    if (!graph) return
    const now = graph.context.currentTime
    graph.input.gain.setTargetAtTime(eq.enabled ? 10 ** (eq.preamp / 20) : 1, now, 0.015)
    graph.filters.forEach((filter, band) => filter.gain.setTargetAtTime(eq.enabled ? (eq.bands[band] ?? 0) : 0, now, 0.015))
    this.refreshLimiter()
  }

  private ensureGraph() {
    if (this.graph || this.decks.length === 0) return
    try {
      const context = new AudioContext({ latencyHint: 'playback' })
      const input = context.createGain()
      const filters = EQ_FREQUENCIES.map((frequency, band) => {
        const filter = context.createBiquadFilter()
        filter.type = band === 0 ? 'lowshelf' : band === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking'
        filter.frequency.value = frequency
        filter.Q.value = EQ_Q
        return filter
      })
      const limiter = context.createDynamicsCompressor()
      limiter.knee.value = 0
      limiter.attack.value = 0.003
      limiter.release.value = 0.25
      const analyser = context.createAnalyser()
      analyser.fftSize = 2048
      analyser.smoothingTimeConstant = 0.82
      const sources = this.decks.map((deck) => {
        const source = context.createMediaElementSource(deck.audio)
        const gain = context.createGain()
        gain.gain.value = deck.level
        source.connect(gain)
        gain.connect(input)
        return gain
      })
      let node: AudioNode = input
      for (const filter of filters) {
        node.connect(filter)
        node = filter
      }
      node.connect(limiter)
      limiter.connect(analyser)
      analyser.connect(context.destination)
      this.decks.forEach((deck, at) => {
        deck.gain = sources[at] ?? null
        deck.audio.volume = this.state.volume
      })
      this.graph = { context, input, filters, limiter, analyser }
      if (this.eq) this.setEqualizer(this.eq)
      this.refreshLimiter()
    } catch {
      this.graph = null
    }
  }

  private applyRate() {
    for (const deck of this.decks) {
      deck.audio.preservesPitch = this.state.keepPitch
      deck.audio.playbackRate = this.state.rate
      deck.audio.defaultPlaybackRate = this.state.rate
    }
  }

  private save() {
    if (!this.api || !this.state.ready) return
    window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => {
      const state = this.state
      this.lastSavedPosition = this.currentTime()
      const saved: PlayerSaved = {
        queue: state.queue,
        original: state.original,
        index: state.index,
        position: this.lastSavedPosition,
        volume: state.volume,
        muted: state.muted,
        shuffle: state.shuffle,
        repeat: state.repeat,
        rate: state.rate,
        keepPitch: state.keepPitch,
        lyricsOnline: state.lyricsOnline,
        crossfade: state.crossfade,
        normalize: state.normalize,
        visualizer: state.visualizer,
      }
      this.api?.save(saved)
    }, 300)
  }

  // Mini window

  async toggleMini() {
    if (!this.api) return
    const visible = await this.api.mini.toggle()
    this.set({ miniOpen: visible })
    if (visible) this.pushMini()
  }

  private queueMini() {
    if (this.miniTimer) return
    this.miniTimer = window.setTimeout(() => {
      this.miniTimer = 0
      this.pushMini()
    }, 140)
  }

  private pushMini() {
    if (!this.api) return
    const track = this.current()
    const state: MiniState = {
      has: !!track,
      title: track?.title ?? '',
      artist: track?.artist ?? '',
      cover: track ? coverUrl(this.state.base, track.cover) : null,
      playing: this.state.playing,
      position: this.state.position,
      duration: this.state.duration,
      favorite: !!track && this.state.collections.favorites.includes(track.id),
    }
    this.api.mini.send(state)
  }

  private miniCommand(command: MiniCommand) {
    if (command.type === 'toggle') this.toggle()
    else if (command.type === 'next') this.next()
    else if (command.type === 'previous') this.previous()
    else if (command.type === 'seek') this.seek(command.time)
    else if (command.type === 'favorite') {
      const track = this.current()
      if (track) this.toggleFavorite(track.id)
    }
  }

  private updateMetadata(track: Track) {
    if (!('mediaSession' in navigator)) return
    const art = coverUrl(this.state.base, track.cover)
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: art ? [{ src: art, sizes: '512x512' }] : [],
    })
  }

  private updatePosition() {
    const audio = this.audio
    if (!audio || !('mediaSession' in navigator)) return
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0
    if (duration <= 0) return
    try {
      navigator.mediaSession.setPositionState({
        duration,
        position: Math.min(audio.currentTime, duration),
        playbackRate: audio.playbackRate || 1,
      })
    } catch {
      // Chromium rejects a position past the duration mid-seek.
    }
  }

  private installMediaSession() {
    if (!('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => this.toggle()],
      ['pause', () => this.audio?.pause()],
      ['previoustrack', () => this.previous()],
      ['nexttrack', () => this.next()],
      ['seekto', (details) => this.seek(details.seekTime ?? 0)],
      ['seekbackward', (details) => this.seek(this.currentTime() - (details.seekOffset ?? 10))],
      ['seekforward', (details) => this.seek(this.currentTime() + (details.seekOffset ?? 10))],
      ['stop', () => this.audio?.pause()],
    ]
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler)
      } catch {
        // Older Chromium builds do not know every action.
      }
    }
  }
}

export const music = new MusicStore()

export function useMusic(): Omit<MusicState, 'position'> {
  return useSyncExternalStore(music.subscribe, music.getSnapshot)
}

export function useMusicValue<T extends string | number | boolean | null>(pick: (state: MusicState) => T): T {
  return useSyncExternalStore(music.subscribe, () => pick(music.getState()))
}
