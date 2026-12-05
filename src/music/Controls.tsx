import { useEffect, useState } from 'react'
import { ClockIcon, HeartIcon, MiniWindowIcon, MoonIcon } from './icons'
import { ContextMenu } from './parts'
import type { MenuState } from './parts'
import { music, useMusic, useMusicValue } from './store'

export function HeartButton({ id, className = 'music-btn' }: { id: string; className?: string }) {
  const favorite = useMusicValue((state) => state.collections.favorites.includes(id))
  return (
    <button
      type="button"
      className={className}
      data-on={favorite}
      data-heart="true"
      aria-pressed={favorite}
      aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
      title={favorite ? 'In your favorites' : 'Add to favorites'}
      onClick={() => music.toggleFavorite(id)}
    >
      <HeartIcon filled={favorite} className="h-[18px] w-[18px]" />
    </button>
  )
}

function remaining(endsAt: number): string {
  const minutes = Math.max(1, Math.ceil((endsAt - Date.now()) / 60_000))
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`
}

export function SleepButton({ labeled = false }: { labeled?: boolean }) {
  const { sleep } = useMusic()
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [, setTick] = useState(0)
  useEffect(() => {
    if (sleep?.kind !== 'time') return
    const timer = window.setInterval(() => setTick((value) => value + 1), 15_000)
    return () => window.clearInterval(timer)
  }, [sleep])

  function open(target: HTMLElement) {
    const box = target.getBoundingClientRect()
    const items = [
      ...[15, 30, 45, 60, 90].map((minutes) => ({ label: `In ${minutes} minutes`, onSelect: () => music.setSleep({ minutes }) })),
      { label: 'After this song', onSelect: () => music.setSleep('track') },
      ...(sleep ? [{ label: 'Turn off the timer', danger: true, onSelect: () => music.setSleep(null) }] : []),
    ]
    setMenu({ x: box.left, y: box.top - items.length * 34 - 16, items })
  }

  const text = sleep?.kind === 'time' ? remaining(sleep.endsAt) : sleep?.kind === 'track' ? 'Song' : null
  return (
    <>
      <button
        type="button"
        className={labeled ? 'glass-chip' : 'music-btn'}
        data-on={!!sleep}
        aria-label="Sleep timer"
        title={sleep ? 'Sleep timer is on' : 'Sleep timer'}
        onClick={(event) => open(event.currentTarget)}
      >
        <MoonIcon className="h-[16px] w-[16px]" />
        {labeled ? <span className="ml-1.5">{text ? `Sleep ${text}` : 'Sleep timer'}</span> : text && <span className="ml-1 text-[11px] font-semibold">{text}</span>}
      </button>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </>
  )
}

export function MiniWindowButton({ labeled = false }: { labeled?: boolean }) {
  const open = useMusicValue((state) => state.miniOpen)
  return (
    <button
      type="button"
      className={labeled ? 'glass-chip' : 'music-btn'}
      data-on={open}
      aria-pressed={open}
      aria-label="Mini player window"
      title={open ? 'Close the mini player' : 'Open a small player that stays on top'}
      onClick={() => void music.toggleMini()}
    >
      <MiniWindowIcon className="h-[17px] w-[17px]" />
      {labeled && <span className="ml-1.5">{open ? 'Mini player on' : 'Mini player'}</span>}
    </button>
  )
}

const FADES = [0, 3, 6, 9, 12]

export function PlaybackOptions() {
  const { crossfade, normalize, visualizer } = useMusic()
  const nextFade = FADES[(FADES.indexOf(crossfade) + 1) % FADES.length] ?? 0
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <button
        type="button"
        className="glass-chip"
        data-on={crossfade > 0}
        title={crossfade > 0 ? `Songs overlap by ${crossfade} seconds. Click for ${nextFade === 0 ? 'off' : `${nextFade} seconds`}.` : 'Songs play back to back with no gap. Click to overlap them.'}
        onClick={() => music.setCrossfade(nextFade)}
      >
        <ClockIcon className="mr-1.5 h-[15px] w-[15px]" />
        {crossfade > 0 ? `Crossfade ${crossfade}s` : 'Gapless'}
      </button>
      <button
        type="button"
        className="glass-chip"
        data-on={normalize}
        aria-pressed={normalize}
        title="Evens out loud and quiet songs"
        onClick={() => music.setNormalize(!normalize)}
      >
        {normalize ? 'Even volume on' : 'Even volume off'}
      </button>
      <button
        type="button"
        className="glass-chip"
        data-on={visualizer}
        aria-pressed={visualizer}
        title="Shows the music as moving bars behind the cover"
        onClick={() => music.setVisualizer(!visualizer)}
      >
        {visualizer ? 'Visualizer on' : 'Visualizer off'}
      </button>
      <SleepButton labeled />
      <MiniWindowButton labeled />
    </div>
  )
}
