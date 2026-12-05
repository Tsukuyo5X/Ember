import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { formatTime } from '../../shared/music'
import type { Alternative } from '../../shared/music'
import { CloseIcon } from './icons'
import { Cover } from './parts'
import { music, useMusic } from './store'

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="music-modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="music-modal" role="dialog" aria-modal="true" aria-label={title}>
        <header className="flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          <button type="button" className="link-icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon className="h-4 w-4" />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function NameDialog({
  title,
  initial,
  action,
  onSubmit,
  onClose,
}: {
  title: string
  initial: string
  action: string
  onSubmit: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!name.trim()) return
          onSubmit(name)
          onClose()
        }}
      >
        <input
          ref={input}
          className="music-field"
          value={name}
          maxLength={80}
          placeholder="Playlist name"
          aria-label="Playlist name"
          onChange={(event) => setName(event.target.value)}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className="music-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="music-primary" disabled={!name.trim()}>
            {action}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function PlaylistPicker() {
  const { picker, collections, byId, base } = useMusic()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  if (!picker) return null
  const ids = picker
  const close = () => {
    setCreating(false)
    setName('')
    music.openPicker(null)
  }
  const title = ids.length === 1 ? `Add "${byId.get(ids[0]!)?.title ?? 'song'}" to a playlist` : `Add ${ids.length} songs to a playlist`
  return (
    <Modal title={title} onClose={close}>
      <div className="mt-4 flex max-h-[320px] flex-col gap-1 overflow-y-auto">
        {collections.playlists.length === 0 && !creating && <p className="py-3 text-sm text-[var(--muted)]">You have no playlists yet.</p>}
        {collections.playlists.map((list) => {
          const first = list.ids.map((id) => byId.get(id)).find((track) => track?.cover) ?? null
          return (
            <button
              key={list.id}
              type="button"
              className="picker-row"
              onClick={() => {
                music.addToPlaylist(list.id, ids)
                close()
              }}
            >
              <Cover base={base} track={first} seed={list.name} className="h-10 w-10 rounded-md" />
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-medium">{list.name}</span>
                <span className="block text-xs text-[var(--muted)]">{list.ids.length === 1 ? '1 song' : `${list.ids.length} songs`}</span>
              </span>
            </button>
          )
        })}
      </div>
      {creating ? (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim()) return
            music.createPlaylist(name, ids)
            music.notify(`Created "${name.trim()}" with ${ids.length === 1 ? '1 song' : `${ids.length} songs`}.`)
            close()
          }}
        >
          <input autoFocus className="music-field flex-1" value={name} maxLength={80} placeholder="Playlist name" aria-label="Playlist name" onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="music-primary" disabled={!name.trim()}>
            Create
          </button>
        </form>
      ) : (
        <button type="button" className="music-secondary mt-4 w-full justify-center" onClick={() => setCreating(true)}>
          New playlist
        </button>
      )}
    </Modal>
  )
}

export function FixDialog() {
  const { fixing, byId } = useMusic()
  const [options, setOptions] = useState<Alternative[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const track = fixing ? byId.get(fixing) : undefined

  useEffect(() => {
    if (!fixing) return
    let alive = true
    setOptions(null)
    setBusy(null)
    void music.alternatives(fixing).then((found) => {
      if (alive) setOptions(found)
    })
    return () => {
      alive = false
    }
  }, [fixing])

  if (!fixing || !track) return null
  const close = () => {
    if (!busy) music.openFix(null)
  }
  return (
    <Modal title="Pick the right version" onClose={close}>
      <p className="mt-2 text-[13px] text-[var(--muted)]">
        Looking for {track.title} by {track.artist}, about {formatTime(track.duration)} long.
      </p>
      <div className="mt-4 flex max-h-[380px] flex-col gap-1 overflow-y-auto">
        {options === null && <p className="py-6 text-center text-sm text-[var(--muted)]">Searching YouTube</p>}
        {options?.length === 0 && <p className="py-6 text-center text-sm text-[var(--muted)]">No other versions were found.</p>}
        {options?.map((option) => {
          const diff = track.duration > 0 && option.duration > 0 ? Math.round(option.duration - track.duration) : null
          return (
            <div key={option.id} className="picker-row">
              <span className="alt-thumb">{option.thumbnail && <img src={option.thumbnail} alt="" referrerPolicy="no-referrer" />}</span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-medium" title={option.title}>
                  {option.title}
                </span>
                <span className="block truncate text-xs text-[var(--muted)]">
                  {option.channel || 'Unknown channel'} · {formatTime(option.duration)}
                  {diff !== null && Math.abs(diff) > 2 ? ` (${diff > 0 ? '+' : ''}${diff}s)` : diff !== null ? ' · same length' : ''}
                </span>
              </span>
              <button
                type="button"
                className="music-secondary !h-8 !px-4"
                disabled={!!busy}
                onClick={() => {
                  setBusy(option.id)
                  void music.replaceWith(track.id, option.id).then((ok) => {
                    setBusy(null)
                    if (ok) music.openFix(null)
                  })
                }}
              >
                {busy === option.id ? 'Downloading' : 'Use this'}
              </button>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
