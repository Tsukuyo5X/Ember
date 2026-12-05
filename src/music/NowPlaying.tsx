import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { activeLine, NO_LYRICS } from '../../shared/music'
import type { Lyrics, Track } from '../../shared/music'
import { PlaybackOptions, HeartButton } from './Controls'
import { ExpandIcon, NoteIcon } from './icons'
import { Cover, Seekbar, Transport, useCoverColor, Visualizer, Volume } from './parts'
import { coverUrl, music, useMusic, useMusicValue } from './store'

const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5]

export function NowPlaying({ onBrowse }: { onBrowse: () => void }) {
  const state = useMusic()
  const [full, setFull] = useState(false)
  const track = state.queue[state.index] ? state.byId.get(state.queue[state.index]!) ?? null : null
  const art = track ? coverUrl(state.base, track.cover) : null
  const color = useCoverColor(art)

  useEffect(() => {
    if (!full) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setFull(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [full])

  if (!track) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-10 text-center">
        <NoteIcon className="h-10 w-10 text-[var(--muted)]" />
        <p className="text-lg font-semibold">Nothing is playing</p>
        <p className="max-w-sm text-sm text-[var(--muted)]">Pick a song from your library and it will show up here with its lyrics.</p>
        <button type="button" className="music-primary" onClick={onBrowse}>
          Browse songs
        </button>
      </div>
    )
  }

  return (
    <div className="now-playing" style={{ '--cover-rgb': color ?? '120 90 200' } as CSSProperties}>
      <div className="ambient" aria-hidden="true">
        {art ? (
          <>
            <img src={art} alt="" crossOrigin="anonymous" className="ambient-a" />
            <img src={art} alt="" crossOrigin="anonymous" className="ambient-b" />
          </>
        ) : (
          <span className="ambient-fallback" />
        )}
        <span className="ambient-shade" />
        <Visualizer className="now-viz" />
      </div>
      <div className="now-grid" data-full={full}>
        <section className="now-main">
          <Cover base={state.base} track={track} className="now-cover" />
          <div className="mt-6 w-full min-w-0 text-center">
            <div className="flex items-center justify-center gap-2">
              <h2 className="truncate text-2xl font-semibold leading-tight" title={track.title}>
                {track.title}
              </h2>
              <HeartButton id={track.id} />
            </div>
            <p className="mt-1 truncate text-[15px] text-white/70">
              <button type="button" className="hover:underline" onClick={() => music.show('artists', { kind: 'artist', key: track.artist.toLowerCase() })}>
                {track.artist}
              </button>
              <span className="px-1.5 text-white/40">·</span>
              <button
                type="button"
                className="hover:underline"
                onClick={() => music.show('albums', { kind: 'album', key: `${track.albumArtist.toLowerCase()}\u0000${track.album.toLowerCase()}` })}
              >
                {track.album}
              </button>
            </p>
          </div>
          <div className="mt-5 w-full">
            <Seekbar />
          </div>
          <div className="mt-3">
            <Transport size="lg" />
          </div>
          <div className="mt-5 flex w-full flex-wrap items-center justify-center gap-x-5 gap-y-3">
            <Volume width="w-28" />
            <SpeedControl rate={state.rate} keepPitch={state.keepPitch} />
          </div>
          <div className="mt-4 w-full">
            <PlaybackOptions />
          </div>
        </section>
        <LyricsPanel track={track} online={state.lyricsOnline} full={full} onFull={() => setFull((value) => !value)} />
      </div>
    </div>
  )
}

function SpeedControl({ rate, keepPitch }: { rate: number; keepPitch: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="speed-group" role="radiogroup" aria-label="Playback speed">
        {SPEEDS.map((speed) => (
          <button
            key={speed}
            type="button"
            role="radio"
            aria-checked={Math.abs(rate - speed) < 0.01}
            data-on={Math.abs(rate - speed) < 0.01}
            onClick={() => music.setRate(speed)}
          >
            {speed}×
          </button>
        ))}
      </div>
      <button
        type="button"
        className="glass-chip"
        data-on={keepPitch}
        aria-pressed={keepPitch}
        title={keepPitch ? 'Pitch stays natural at any speed' : 'Pitch follows speed, like a record'}
        onClick={() => music.setKeepPitch(!keepPitch)}
      >
        {keepPitch ? 'Keep pitch' : 'Pitch shift'}
      </button>
    </div>
  )
}

function LyricsPanel({ track, online, full, onFull }: { track: Track; online: boolean; full: boolean; onFull: () => void }) {
  const offset = useMusicValue((state) => state.collections.offsets[track.id] ?? 0)
  const playing = useMusicValue((state) => state.playing)
  const offsetRef = useRef(offset)
  offsetRef.current = offset
  const [lyrics, setLyrics] = useState<Lyrics>(NO_LYRICS)
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [active, setActive] = useState(-1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([])
  const manualUntil = useRef(0)
  const activeRef = useRef(-1)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setActive(-1)
    activeRef.current = -1
    void music.lyrics(track.id, online).then((found) => {
      if (!alive) return
      setLyrics(found ?? NO_LYRICS)
      setLoading(false)
      scrollRef.current?.scrollTo({ top: 0 })
    })
    return () => {
      alive = false
    }
  }, [track.id, online])

  useEffect(() => {
    if (!playing || !lyrics.synced || lyrics.lines.length === 0) return
    let frame = 0
    const tick = () => {
      const time = music.currentTime() + 0.15 + offsetRef.current
      const index = activeLine(lyrics.lines, time)
      if (index !== activeRef.current) {
        activeRef.current = index
        setActive(index)
      }
      const line = lyrics.lines[index]
      const element = lineRefs.current[index]
      if (line && element) {
        const next = lyrics.lines[index + 1]?.time ?? line.time + 5
        const span = Math.max(0.3, next - line.time)
        element.style.setProperty('--line-progress', `${Math.min(1, Math.max(0, (time - line.time) / span)) * 100}%`)
        if (line.words) {
          const words = element.querySelectorAll<HTMLElement>('[data-word]')
          line.words.forEach((word, at) => {
            const node = words[at]
            if (node) node.dataset.sung = String(word.time <= time)
          })
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [lyrics, playing])

  useEffect(() => {
    if (active < 0 || Date.now() < manualUntil.current) return
    const element = lineRefs.current[active]
    const scroller = scrollRef.current
    if (!element || !scroller) return
    const target = element.offsetTop - scroller.clientHeight * 0.38 + element.clientHeight / 2
    scroller.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
  }, [active])

  async function searchOnce() {
    setSearching(true)
    const found = await music.lyrics(track.id, true)
    setLyrics(found ?? NO_LYRICS)
    setSearching(false)
  }

  const sourceLabel =
    lyrics.source === 'file' ? 'From a lyrics file next to the song' : lyrics.source === 'tags' ? 'From the song file' : lyrics.source === 'lrclib' ? 'From LRCLIB' : ''

  return (
    <section className="lyrics-panel" aria-label="Lyrics">
      <div className="lyrics-head">
        <span className="min-w-0 truncate text-xs font-semibold uppercase tracking-[0.14em] text-white/55">
          {full ? `${track.title} · ${track.artist}` : lyrics.synced ? 'Synced lyrics' : 'Lyrics'}
        </span>
        {lyrics.synced && (
          <div className="sync-nudge" role="group" aria-label="Lyrics timing">
            <button type="button" aria-label="Show lyrics later" title="Lyrics appear later" onClick={() => music.setLyricOffset(track.id, offset - 0.25)}>
              −
            </button>
            <button
              type="button"
              className="sync-value"
              title="Double-click to reset the timing"
              onDoubleClick={() => music.setLyricOffset(track.id, 0)}
            >
              {offset === 0 ? 'Sync' : `${offset > 0 ? '+' : ''}${offset.toFixed(2)}s`}
            </button>
            <button type="button" aria-label="Show lyrics earlier" title="Lyrics appear earlier" onClick={() => music.setLyricOffset(track.id, offset + 0.25)}>
              +
            </button>
          </div>
        )}
        <button
          type="button"
          className="glass-chip"
          aria-pressed={full}
          aria-label={full ? 'Leave full screen lyrics' : 'Full screen lyrics'}
          title={full ? 'Back to the player' : 'Full screen lyrics'}
          onClick={onFull}
        >
          <ExpandIcon collapse={full} className="h-[15px] w-[15px]" />
        </button>
        <button
          type="button"
          className="glass-chip"
          data-on={online}
          aria-pressed={online}
          title="Looks up lyrics on lrclib.net when a song has none. Sends the title, artist, album, and length."
          onClick={() => music.setLyricsOnline(!online)}
        >
          {online ? 'Online lookup on' : 'Online lookup off'}
        </button>
      </div>
      <div
        ref={scrollRef}
        className="lyrics-scroll"
        data-synced={lyrics.synced}
        onWheel={() => {
          manualUntil.current = Date.now() + 3500
        }}
        onPointerDown={() => {
          manualUntil.current = Date.now() + 3500
        }}
      >
        {loading ? (
          <p className="lyrics-empty">Looking for lyrics</p>
        ) : lyrics.lines.length === 0 ? (
          <div className="lyrics-empty">
            <p className="text-lg font-semibold text-white/85">No lyrics for this song</p>
            <p className="mt-2 max-w-xs text-sm text-white/55">
              Put a .lrc file with the same name next to the song, or search LRCLIB. A search sends the title, artist, album, and length to lrclib.net.
            </p>
            {!online && (
              <button type="button" className="glass-chip mt-4" disabled={searching} onClick={() => void searchOnce()}>
                {searching ? 'Searching' : 'Search LRCLIB'}
              </button>
            )}
          </div>
        ) : (
          <div className="lyrics-lines">
            {lyrics.lines.map((line, at) => {
              const state = !lyrics.synced ? 'plain' : at === active ? 'active' : at < active ? 'past' : 'future'
              return (
                <button
                  key={`${line.time}-${at}`}
                  ref={(node) => {
                    lineRefs.current[at] = node
                  }}
                  type="button"
                  className="lyric-line"
                  data-state={state}
                  data-empty={!line.text}
                  disabled={!lyrics.synced}
                  onClick={() => {
                    manualUntil.current = 0
                    music.seek(line.time)
                  }}
                >
                  {line.words
                    ? line.words.map((word, index) => (
                        <span key={index} data-word="" data-sung="false">
                          {word.text}
                        </span>
                      ))
                    : line.text || '♪'}
                </button>
              )
            })}
            {sourceLabel && <p className="lyrics-source">{sourceLabel}</p>}
          </div>
        )}
      </div>
    </section>
  )
}
