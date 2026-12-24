import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { formatTime } from '../../shared/music'
import type { Track } from '../../shared/music'
import { NextIcon, NoteIcon, PauseIcon, PlayIcon, PreviousIcon, RepeatIcon, ShuffleIcon, SpeakerIcon } from './icons'
import { coverUrl, music, useMusic, useMusicValue } from './store'

function hue(seed: string): number {
  let value = 0
  for (let index = 0; index < seed.length; index += 1) value = (value * 31 + seed.charCodeAt(index)) % 360
  return value
}

export function Cover({
  base,
  track,
  seed,
  className = '',
  round = false,
}: {
  base: string
  track: Pick<Track, 'cover' | 'album'> | null
  seed?: string
  className?: string
  round?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const url = track ? coverUrl(base, track.cover) : null
  useEffect(() => setFailed(false), [url])
  const tint = hue(seed ?? track?.album ?? 'ember')
  const style: CSSProperties = {
    background: `radial-gradient(circle at 30% 25%, hsl(${tint} 70% 58% / 0.9), transparent 60%), radial-gradient(circle at 75% 80%, hsl(${(tint + 60) % 360} 70% 45% / 0.85), transparent 55%), hsl(${tint} 30% 14%)`,
  }
  return (
    <span className={`cover ${round ? 'rounded-full' : ''} ${className}`} style={url && !failed ? undefined : style}>
      {url && !failed ? (
        <img src={url} alt="" crossOrigin="anonymous" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <NoteIcon className="h-[38%] w-[38%] text-white/75" />
      )}
    </span>
  )
}

const colorCache = new Map<string, string | null>()

export function useCoverColor(url: string | null): string | null {
  const [color, setColor] = useState<string | null>(() => (url ? (colorCache.get(url) ?? null) : null))
  useEffect(() => {
    if (!url) {
      setColor(null)
      return
    }
    if (colorCache.has(url)) {
      setColor(colorCache.get(url) ?? null)
      return
    }
    let alive = true
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 24
        canvas.height = 24
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return
        context.drawImage(image, 0, 0, 24, 24)
        const data = context.getImageData(0, 0, 24, 24).data
        let red = 0
        let green = 0
        let blue = 0
        let weight = 0
        for (let index = 0; index < data.length; index += 4) {
          const r = data[index]
          const g = data[index + 1]
          const b = data[index + 2]
          const max = Math.max(r, g, b)
          const min = Math.min(r, g, b)
          const saturation = max === 0 ? 0 : (max - min) / max
          const light = (max + min) / 510
          const w = 0.15 + saturation * 2 * (1 - Math.abs(light - 0.5))
          red += r * w
          green += g * w
          blue += b * w
          weight += w
        }
        const value = weight > 0 ? `${Math.round(red / weight)} ${Math.round(green / weight)} ${Math.round(blue / weight)}` : null
        colorCache.set(url, value)
        if (alive) setColor(value)
      } catch {
        colorCache.set(url, null)
      }
    }
    image.onerror = () => colorCache.set(url, null)
    image.src = url
    return () => {
      alive = false
    }
  }, [url])
  return color
}

export function Seekbar({ compact = false }: { compact?: boolean }) {
  const position = useMusicValue(s => s.position)
  const duration = useMusicValue(s => s.duration)
  const [dragging, setDragging] = useState<number | null>(null)
  const value = dragging ?? position
  const max = duration > 0 ? duration : 1
  const fill = Math.min(100, (value / max) * 100)
  return (
    <div className={`flex w-full items-center gap-2.5 ${compact ? 'text-[11px]' : 'text-xs'}`}>
      <span className="w-10 shrink-0 text-right tabular-nums text-[var(--muted)]">{formatTime(value)}</span>
      <input
        type="range"
        className="music-range flex-1"
        min={0}
        max={max}
        step={0.1}
        value={Math.min(value, max)}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        aria-label="Seek"
        aria-valuetext={`${formatTime(value)} of ${formatTime(duration)}`}
        disabled={duration <= 0}
        onPointerDown={() => setDragging(position)}
        onPointerUp={(event) => {
          music.seek(Number(event.currentTarget.value))
          setDragging(null)
        }}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (dragging !== null) setDragging(next)
          else music.seek(next)
        }}
      />
      <span className="w-10 shrink-0 tabular-nums text-[var(--muted)]">{formatTime(duration)}</span>
    </div>
  )
}

export function Transport({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { playing, shuffle, repeat, buffering, index, queue } = useMusic()
  const large = size === 'lg'
  const hasTrack = index !== -1
  return (
    <div className={`flex items-center justify-center ${large ? 'gap-5' : 'gap-2'}`}>
      <button
        type="button"
        className="music-btn"
        data-on={shuffle}
        aria-pressed={shuffle}
        aria-label="Shuffle"
        title={shuffle ? 'Shuffle is on' : 'Shuffle'}
        onClick={() => music.toggleShuffle()}
      >
        <ShuffleIcon className={large ? 'h-5 w-5' : 'h-4 w-4'} />
      </button>
      <button type="button" className="music-btn" aria-label="Previous" disabled={!hasTrack} onClick={() => music.previous()}>
        <PreviousIcon className={large ? 'h-6 w-6' : 'h-[18px] w-[18px]'} />
      </button>
      <button
        type="button"
        className={`music-play ${large ? 'h-16 w-16' : 'h-9 w-9'}`}
        data-busy={buffering && playing}
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => music.toggle()}
      >
        {playing ? (
          <PauseIcon className={large ? 'h-7 w-7' : 'h-[18px] w-[18px]'} />
        ) : (
          <PlayIcon className={large ? 'h-7 w-7' : 'h-[18px] w-[18px]'} />
        )}
      </button>
      <button
        type="button"
        className="music-btn"
        aria-label="Next"
        disabled={!hasTrack || (index >= queue.length - 1 && repeat !== 'all')}
        onClick={() => music.next()}
      >
        <NextIcon className={large ? 'h-6 w-6' : 'h-[18px] w-[18px]'} />
      </button>
      <button
        type="button"
        className="music-btn"
        data-on={repeat !== 'off'}
        aria-label={repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off'}
        title={repeat === 'one' ? 'Repeating this song' : repeat === 'all' ? 'Repeating the queue' : 'Repeat'}
        onClick={() => music.cycleRepeat()}
      >
        <RepeatIcon one={repeat === 'one'} className={large ? 'h-5 w-5' : 'h-4 w-4'} />
      </button>
    </div>
  )
}

export function Volume({ width = 'w-24' }: { width?: string }) {
  const { volume, muted } = useMusic()
  const shown = muted ? 0 : volume
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        className="music-btn"
        aria-label={muted ? 'Unmute' : 'Mute'}
        onClick={() => music.toggleMute()}
      >
        <SpeakerIcon level={shown === 0 ? 0 : shown < 0.5 ? 1 : 2} className="h-[18px] w-[18px]" />
      </button>
      <input
        type="range"
        className={`music-range ${width}`}
        min={0}
        max={1}
        step={0.01}
        value={shown}
        style={{ '--fill': `${shown * 100}%` } as CSSProperties}
        aria-label="Volume"
        aria-valuetext={`${Math.round(shown * 100)}%`}
        onChange={(event) => music.setVolume(Number(event.target.value))}
        onWheel={(event) => music.setVolume(shown + (event.deltaY < 0 ? 0.05 : -0.05))}
      />
    </div>
  )
}

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

export interface MenuState {
  x: number
  y: number
  items: MenuItem[]
}

export function ContextMenu({ menu, onClose }: { menu: MenuState | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ x: 0, y: 0 })
  useLayoutEffect(() => {
    if (!menu || !ref.current) return
    const box = ref.current.getBoundingClientRect()
    setPosition({
      x: Math.max(8, Math.min(menu.x, window.innerWidth - box.width - 8)),
      y: Math.max(8, Math.min(menu.y, window.innerHeight - box.height - 8)),
    })
  }, [menu])
  useEffect(() => {
    if (!menu) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return
      if (event.type === 'pointerdown' && ref.current?.contains(event.target as Node)) return
      onClose()
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', close, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', close, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
    }
  }, [menu, onClose])
  if (!menu) return null
  return (
    <div ref={ref} className="music-menu" role="menu" style={{ left: position.x, top: position.y }}>
      {menu.items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          data-danger={item.danger}
          disabled={item.disabled}
          onClick={() => {
            onClose()
            item.onSelect()
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export function Notice() {
  const { notice, progress } = useMusic()
  if (!notice && !progress) return null
  return (
    <div className="music-notice" role="status">
      {progress
        ? `Reading ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()} songs`
        : notice}
    </div>
  )
}

export function EqualizerBars({ playing }: { playing: boolean }) {
  return (
    <span className="eq-bars" data-on={playing} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  )
}

export function Pill({ children }: { children: ReactNode }) {
  return <span className="music-chip">{children}</span>
}

export function accentStyle(rgb: string | null): CSSProperties | undefined {
  if (!rgb) return undefined
  const [red, green, blue] = rgb.split(' ').map((part) => Number(part) / 255)
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  let hueValue = 0
  if (delta > 0) {
    if (max === red) hueValue = ((green - blue) / delta) % 6
    else if (max === green) hueValue = (blue - red) / delta + 2
    else hueValue = (red - green) / delta + 4
    hueValue = Math.round(hueValue * 60)
    if (hueValue < 0) hueValue += 360
  }
  const light = (max + min) / 2
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * light - 1))
  const s = Math.round(Math.max(0.5, Math.min(0.88, saturation)) * 100)
  return { '--accent': `hsl(${hueValue} ${s}% 64%)`, '--on-accent': '#0b0b10' } as CSSProperties
}

export function useCoverTheme(): CSSProperties | undefined {
  const { queue, index, byId, base } = useMusic()
  const track = queue[index] ? byId.get(queue[index]!) : undefined
  const color = useCoverColor(track ? coverUrl(base, track.cover) : null)
  return accentStyle(color)
}

export function Visualizer({ className = '' }: { className?: string }) {
  const playing = useMusicValue((state) => state.playing)
  const enabled = useMusicValue((state) => state.visualizer)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !enabled) return
    const context = canvas.getContext('2d')
    if (!context) return
    const bars = 56
    const levels = new Float32Array(bars)
    let data: Uint8Array<ArrayBuffer> | null = null
    let frame = 0
    let width = 0
    let height = 0
    const resize = () => {
      const ratio = window.devicePixelRatio || 1
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = Math.max(1, Math.round(width * ratio))
      canvas.height = Math.max(1, Math.round(height * ratio))
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    const draw = () => {
      const analyser = music.analyser()
      let busy = false
      if (analyser && playing) {
        if (!data || data.length !== analyser.frequencyBinCount) data = new Uint8Array(analyser.frequencyBinCount)
        analyser.getByteFrequencyData(data)
        const top = Math.min(data.length - 1, Math.floor(data.length * 0.62))
        for (let bar = 0; bar < bars; bar += 1) {
          const from = Math.max(1, Math.floor(1.5 * (top / 1.5) ** (bar / bars)))
          const to = Math.max(from + 1, Math.floor(1.5 * (top / 1.5) ** ((bar + 1) / bars)))
          let peak = 0
          for (let bin = from; bin < to && bin < data.length; bin += 1) peak = Math.max(peak, data[bin] ?? 0)
          const value = Math.pow(peak / 255, 1.6)
          levels[bar] = value > levels[bar] ? value : levels[bar] * 0.9 + value * 0.1
        }
        busy = true
      } else {
        for (let bar = 0; bar < bars; bar += 1) {
          levels[bar] *= 0.9
          if (levels[bar] > 0.004) busy = true
        }
      }
      if (!busy) {
        context.clearRect(0, 0, width, height)
        frame = 0
        return
      }
      frame = requestAnimationFrame(draw)
      context.clearRect(0, 0, width, height)
      const rgb = getComputedStyle(canvas).getPropertyValue('--cover-rgb').trim().replace(/\s+/g, ',') || '255,255,255'
      const gradient = context.createLinearGradient(0, height, 0, 0)
      gradient.addColorStop(0, `rgba(${rgb},0.55)`)
      gradient.addColorStop(1, `rgba(${rgb},0.08)`)
      context.fillStyle = gradient
      const gap = 3
      const barWidth = Math.max(2, (width - gap * (bars - 1)) / bars)
      const radius = Math.min(4, barWidth / 2)
      for (let bar = 0; bar < bars; bar += 1) {
        const size = Math.max(2, levels[bar] * height)
        const x = bar * (barWidth + gap)
        context.beginPath()
        context.roundRect(x, height - size, barWidth, size, radius)
        context.fill()
      }
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [enabled, playing])
  if (!enabled) return null
  return <canvas ref={canvasRef} className={`visualizer ${className}`} aria-hidden="true" />
}
