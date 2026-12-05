import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { formatTime } from '../../shared/music'
import type { Track } from '../../shared/music'
import { MoreIcon, PlayIcon } from './icons'
import { Cover, EqualizerBars } from './parts'
import { useMusic } from './store'

const ROW = 56
const OVERSCAN = 12

interface TrackListProps {
  tracks: Track[]
  scrollRef: RefObject<HTMLElement | null>
  numbered?: boolean
  showAlbum?: boolean
  onPlay: (index: number) => void
  onMenu: (track: Track, index: number, x: number, y: number) => void
}

export function TrackList({ tracks, scrollRef, numbered = false, showAlbum = true, onPlay, onMenu }: TrackListProps) {
  const { base, queue, index, playing } = useMusic()
  const currentId = queue[index] ?? null
  const listRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 40 })

  useLayoutEffect(() => {
    const scroller = scrollRef.current
    const list = listRef.current
    if (!scroller || !list) return
    const update = () => {
      const top = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      const offset = scroller.scrollTop - top
      const start = Math.max(0, Math.floor(offset / ROW) - OVERSCAN)
      const end = Math.min(tracks.length, Math.ceil((offset + scroller.clientHeight) / ROW) + OVERSCAN)
      setRange((current) => (current.start === start && current.end === end ? current : { start, end }))
    }
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [scrollRef, tracks.length])

  useEffect(() => {
    setRange((current) => ({ start: Math.min(current.start, tracks.length), end: Math.min(Math.max(current.end, 40), tracks.length) }))
  }, [tracks.length])

  const visible = tracks.slice(range.start, Math.max(range.start, range.end))

  return (
    <div ref={listRef} className="relative" style={{ height: tracks.length * ROW }} role="list">
      {visible.map((track, offset) => {
        const at = range.start + offset
        const current = track.id === currentId
        return (
          <div
            key={`${track.id}-${at}`}
            role="listitem"
            className="track-row"
            data-current={current}
            style={{ top: at * ROW }}
            tabIndex={0}
            onClick={() => onPlay(at)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onPlay(at)
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault()
                const box = event.currentTarget.getBoundingClientRect()
                onMenu(track, at, box.right - 160, box.bottom)
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              onMenu(track, at, event.clientX, event.clientY)
            }}
          >
            <span className="track-lead">
              {current ? (
                <EqualizerBars playing={playing} />
              ) : (
                <span className="track-number">{numbered ? (track.track ?? at + 1) : at + 1}</span>
              )}
              <span className="track-hover-play">
                <PlayIcon className="h-4 w-4" />
              </span>
            </span>
            {!numbered && <Cover base={base} track={track} className="h-10 w-10 rounded-md" />}
            <span className="min-w-0 flex-1">
              <span className="track-title block truncate">{track.title}</span>
              <span className="block truncate text-xs text-[var(--muted)]">{track.artist}</span>
            </span>
            {showAlbum && <span className="track-album hidden min-w-0 truncate text-[13px] text-[var(--muted)] min-[980px]:block">{track.album}</span>}
            <span className="w-12 shrink-0 text-right text-xs tabular-nums text-[var(--muted)]">
              {track.duration > 0 ? formatTime(track.duration) : ''}
            </span>
            <button
              type="button"
              className="track-more"
              aria-label={`More for ${track.title}`}
              onClick={(event) => {
                event.stopPropagation()
                const box = event.currentTarget.getBoundingClientRect()
                onMenu(track, at, box.left - 150, box.bottom + 4)
              }}
            >
              <MoreIcon className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
