import { forwardRef } from 'react'
import { LyricsIcon, QueueIcon } from './icons'
import { HeartButton, MiniWindowButton, SleepButton } from './Controls'
import { Cover, Seekbar, Transport, useCoverTheme, Volume } from './parts'
import { music, useMusic } from './store'
import type { MusicScreen } from './store'

export const MiniPlayer = forwardRef<HTMLElement, { onOpen: (screen: MusicScreen) => void; musicOpen: boolean }>(function MiniPlayer(
  { onOpen, musicOpen },
  ref,
) {
  const { queue, index, byId, base, screen } = useMusic()
  const track = queue[index] ? byId.get(queue[index]!) ?? null : null
  const theme = useCoverTheme()
  if (!track) return null
  const lyricsOpen = musicOpen && screen === 'playing'
  const queueOpen = musicOpen && screen === 'queue'
  return (
    <footer ref={ref} className="mini-player no-drag" style={theme} aria-label="Music player">
      <button type="button" className="flex min-w-0 items-center gap-3 text-left" onClick={() => onOpen('playing')} title="Open now playing">
        <Cover base={base} track={track} className="h-12 w-12 shrink-0 rounded-lg" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{track.title}</span>
          <span className="block truncate text-xs text-[var(--muted)]">{track.artist}</span>
        </span>
      </button>
      <div className="flex min-w-0 flex-col items-center gap-0.5">
        <Transport />
        <Seekbar compact />
      </div>
      <div className="flex items-center justify-end gap-1">
        <HeartButton id={track.id} />
        <SleepButton />
        <MiniWindowButton />
        <button
          type="button"
          className="music-btn"
          data-on={lyricsOpen}
          aria-label="Lyrics"
          title="Now playing and lyrics"
          onClick={() => (lyricsOpen ? music.show('songs') : onOpen('playing'))}
        >
          <LyricsIcon className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          className="music-btn"
          data-on={queueOpen}
          aria-label="Queue"
          title="Queue"
          onClick={() => (queueOpen ? music.show('songs') : onOpen('queue'))}
        >
          <QueueIcon className="h-[18px] w-[18px]" />
        </button>
        <Volume />
      </div>
    </footer>
  )
})
