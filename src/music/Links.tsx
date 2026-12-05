import { useState } from 'react'
import { findLink, linkService } from '../../shared/music'
import type { LinkJob, LinkService } from '../../shared/music'
import { CloseIcon, LinkIcon, PlayIcon } from './icons'
import { music, useMusic } from './store'

const SERVICE_NAMES: Record<LinkService, string> = { youtube: 'YouTube', spotify: 'Spotify', apple: 'Apple Music' }

export function LinkBox({ autoFocus = false, wide = false }: { autoFocus?: boolean; wide?: boolean }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const service = linkService(value.trim())

  async function submit() {
    if (!value.trim() || busy) return
    if (!linkService(value.trim()) && !findLink(value)) {
      void music.search(value)
      setValue('')
      return
    }
    setBusy(true)
    const ok = await music.addLink(value)
    setBusy(false)
    if (ok) setValue('')
  }

  return (
    <form
      className="link-box"
      data-wide={wide}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <LinkIcon className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      <input
        value={value}
        autoFocus={autoFocus}
        placeholder="Search for a song, or paste a Spotify, Apple Music, or YouTube link"
        aria-label="Search for a song or paste a link"
        spellCheck={false}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation()
            setValue('')
          }
        }}
      />
      {service && <span className="link-service" data-service={service}>{SERVICE_NAMES[service]}</span>}
      <button type="submit" className="link-add" disabled={!value.trim() || busy}>
        {value.trim() && !service && !findLink(value) ? 'Search' : 'Add'}
      </button>
    </form>
  )
}

function status(job: LinkJob): string {
  switch (job.phase) {
    case 'queued':
      return 'Up next'
    case 'setup':
      return job.message ?? 'Getting ready'
    case 'reading':
      return job.message ?? `Reading the ${SERVICE_NAMES[job.service]} link`
    case 'downloading':
      if (job.total > 1) return `${job.done} of ${job.total}${job.current ? ` · ${job.current}` : ''}`
      return job.current ? `Downloading ${job.current}` : 'Downloading'
    case 'done':
      return `${job.ids.length === 1 ? 'Added to your library' : `Added ${job.ids.length} songs`}${job.message ? `. ${job.message}` : ''}`
    default:
      return job.message ?? ''
  }
}

function fraction(job: LinkJob): number | null {
  if (job.phase === 'setup') return job.percent > 0 ? job.percent / 100 : null
  if (job.phase !== 'downloading') return null
  if (job.total > 1) return Math.min(1, (job.done + job.percent / 100 / 2) / job.total)
  return job.percent / 100
}

export function LinkJobs() {
  const { links } = useMusic()
  if (links.length === 0) return null
  const finished = links.some((job) => job.phase === 'done' || job.phase === 'failed' || job.phase === 'stopped')
  return (
    <section className="link-jobs" aria-label="Links being added" aria-live="polite">
      {links.slice(0, 4).map((job) => {
        const active = job.phase === 'queued' || job.phase === 'setup' || job.phase === 'reading' || job.phase === 'downloading'
        const amount = fraction(job)
        return (
          <article key={job.id} className="link-job" data-phase={job.phase}>
            <span className="link-service" data-service={job.service}>
              {SERVICE_NAMES[job.service]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold" title={job.title}>
                {job.title === job.url ? 'New link' : job.title}
              </p>
              <p className="truncate text-[11.5px] text-[var(--muted)]" title={status(job)}>
                {status(job)}
              </p>
              {active && (
                <div className="link-progress" data-indeterminate={amount === null}>
                  <span style={{ width: amount === null ? undefined : `${Math.max(3, amount * 100)}%` }} />
                </div>
              )}
            </div>
            {job.phase === 'done' && job.ids.length > 0 && (
              <button type="button" className="link-icon-btn" aria-label={`Play ${job.title}`} onClick={() => music.playList(job.ids, 0)}>
                <PlayIcon className="h-4 w-4" />
              </button>
            )}
            {active && (
              <button type="button" className="link-icon-btn" aria-label={`Stop adding ${job.title}`} onClick={() => music.stopLink(job.id)}>
                <CloseIcon className="h-4 w-4" />
              </button>
            )}
          </article>
        )
      })}
      {finished && (
        <button type="button" className="linkish self-end px-1" onClick={() => music.dismissLinks()}>
          Clear finished
        </button>
      )}
    </section>
  )
}
