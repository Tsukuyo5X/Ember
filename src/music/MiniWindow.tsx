import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { formatTime } from '../../shared/music'
import type { MiniCommand, MiniState } from '../../shared/music'
import { CloseIcon, HeartIcon, NextIcon, NoteIcon, PauseIcon, PlayIcon, PreviousIcon } from './icons'
import { accentStyle, useCoverColor } from './parts'

function mini() {
  return window.ember!.music.mini
}

function send(command: MiniCommand) {
  mini().command(command)
}

export function MiniWindow() {
  const [state, setState] = useState<MiniState | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const color = useCoverColor(state?.cover ?? null)

  useEffect(() => {
    document.title = 'Ember mini player'
    return mini().onState(setState)
  }, [])

  const max = state && state.duration > 0 ? state.duration : 1
  const value = dragging ?? state?.position ?? 0
  const fill = Math.min(100, (value / max) * 100)
  const style = { ...accentStyle(color), '--cover-rgb': color ?? '120 90 200' } as CSSProperties

  return (
    <div className="mini-window" style={style}>
      <div className="mini-window-glow" aria-hidden="true" />
      <button type="button" className="mini-window-close no-drag" aria-label="Close the mini player" title="Close" onClick={() => mini().close()}>
        <CloseIcon className="h-3.5 w-3.5" />
      </button>
      <button type="button" className="mini-window-cover no-drag" aria-label="Open Ember" title="Open Ember" onClick={() => mini().focusMain()}>
        {state?.cover ? <img src={state.cover} alt="" draggable={false} /> : <NoteIcon className="h-8 w-8 text-white/70" />}
      </button>
      <div className="mini-window-body">
        {state?.has ? (
          <>
            <div className="min-w-0 pr-6">
              <p className="truncate text-[14px] font-semibold leading-tight" title={state.title}>
                {state.title}
              </p>
              <p className="truncate text-[12px] text-white/60" title={state.artist}>
                {state.artist}
              </p>
            </div>
            <div className="no-drag flex items-center gap-2 text-[10.5px] tabular-nums text-white/55">
              <span className="w-8 text-right">{formatTime(value)}</span>
              <input
                type="range"
                className="music-range flex-1"
                min={0}
                max={max}
                step={0.1}
                value={Math.min(value, max)}
                style={{ '--fill': `${fill}%` } as CSSProperties}
                aria-label="Seek"
                disabled={state.duration <= 0}
                onPointerDown={() => setDragging(state.position)}
                onPointerUp={(event) => {
                  send({ type: 'seek', time: Number(event.currentTarget.value) })
                  setDragging(null)
                }}
                onChange={(event) => {
                  if (dragging !== null) setDragging(Number(event.target.value))
                  else send({ type: 'seek', time: Number(event.target.value) })
                }}
              />
              <span className="w-8">{formatTime(state.duration)}</span>
            </div>
            <div className="no-drag flex items-center gap-1.5">
              <button type="button" className="music-btn" data-on={state.favorite} aria-label={state.favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => send({ type: 'favorite' })}>
                <HeartIcon filled={state.favorite} className="h-[17px] w-[17px]" />
              </button>
              <span className="flex-1" />
              <button type="button" className="music-btn" aria-label="Previous" onClick={() => send({ type: 'previous' })}>
                <PreviousIcon className="h-[18px] w-[18px]" />
              </button>
              <button type="button" className="music-play h-9 w-9" aria-label={state.playing ? 'Pause' : 'Play'} onClick={() => send({ type: 'toggle' })}>
                {state.playing ? <PauseIcon className="h-[18px] w-[18px]" /> : <PlayIcon className="h-[18px] w-[18px]" />}
              </button>
              <button type="button" className="music-btn" aria-label="Next" onClick={() => send({ type: 'next' })}>
                <NextIcon className="h-[18px] w-[18px]" />
              </button>
              <span className="flex-1" />
              <span className="w-[17px]" />
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col justify-center">
            <p className="text-[14px] font-semibold">Nothing is playing</p>
            <p className="text-[12px] text-white/55">Pick a song in Ember and it shows up here.</p>
          </div>
        )}
      </div>
    </div>
  )
}
