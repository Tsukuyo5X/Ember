import { useEffect, useMemo, useRef, useState } from 'react'
import { formatTime, youtubeSource, youtubeVideoId } from '../../shared/music'
import type { SearchResult } from '../../shared/music'
import { PlayIcon, PlusIcon, SearchIcon } from './icons'
import { music, useMusic } from './store'

const HISTORY_KEY = 'ember.music.searches'
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

function readHistory(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]') as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 8) : []
  } catch {
    return []
  }
}

function remember(query: string) {
  const next = [query, ...readHistory().filter((item) => item.toLowerCase() !== query.toLowerCase())].slice(0, 8)
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {
    // History is optional.
  }
}

export function SearchView() {
  const { search, tracks, links } = useMusic()
  const [value, setValue] = useState(search.query)
  const [history, setHistory] = useState(readHistory)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  useEffect(() => {
    setValue(search.query)
  }, [search.query])

  const owned = useMemo(() => {
    const map = new Map<string, string>()
    for (const track of tracks) {
      const video = youtubeVideoId(track.source)
      if (video) map.set(video, track.id)
    }
    return map
  }, [tracks])

  function submit(query: string) {
    const clean = query.trim()
    if (!clean) return
    remember(clean)
    setHistory(readHistory())
    void music.search(clean)
  }

  function progressFor(result: SearchResult): number | null {
    const job = links.find((item) => item.url === youtubeSource(result.id) && (item.phase === 'queued' || item.phase === 'setup' || item.phase === 'reading' || item.phase === 'downloading'))
    if (!job) return null
    return job.phase === 'downloading' ? job.percent : 0
  }

  function play(result: SearchResult) {
    const id = owned.get(result.id)
    if (id) music.playList([id], 0)
    else void music.addResult(result, 'play')
  }

  return (
    <div className="px-8 pb-12 pt-8">
      <h1 className="text-[30px] font-semibold leading-tight">Search</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">Find any song, album, or artist. Pick a result and it plays with no ads.</p>
      <form
        className="link-box mt-5"
        data-wide="true"
        onSubmit={(event) => {
          event.preventDefault()
          submit(value)
        }}
      >
        <SearchIcon className="h-4 w-4 shrink-0 text-[var(--muted)]" />
        <input
          ref={input}
          value={value}
          placeholder="Search for a song or artist"
          aria-label="Search for music"
          spellCheck={false}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && value) {
              event.stopPropagation()
              setValue('')
            }
          }}
        />
        <button type="submit" className="link-add" disabled={!value.trim() || search.loading}>
          Search
        </button>
      </form>

      {!search.query && !search.loading && (
        <div className="mt-6">
          {history.length > 0 ? (
            <>
              <p className="kicker">Recent searches</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {history.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="music-chip hover:brightness-125"
                    onClick={() => {
                      setValue(item)
                      submit(item)
                    }}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-[var(--muted)]">Try an artist name, a song title, or both.</p>
          )}
        </div>
      )}

      {search.loading && search.results.length === 0 && <p className="mt-8 text-sm text-[var(--muted)]">Searching for "{search.query}"</p>}
      {search.error && (
        <div className="mt-8">
          <p className="text-sm text-[var(--muted)]">{search.error}</p>
          <button type="button" className="music-secondary mt-3" onClick={() => submit(search.query)}>
            Try again
          </button>
        </div>
      )}
      {!search.loading && !search.error && search.query && search.results.length === 0 && (
        <p className="mt-8 text-sm text-[var(--muted)]">Nothing matched "{search.query}". Try different words.</p>
      )}

      {search.results.length > 0 && (
        <div className="mt-6 flex flex-col" aria-busy={search.loading}>
          <p className="kicker mb-2">Results for "{search.query}"</p>
          {search.results.map((result) => {
            const have = owned.has(youtubeSource(result.id))
            const adding = progressFor(result)
            return (
              <div key={result.id} className="search-row" data-adding={adding !== null}>
                <button type="button" className="search-thumb" aria-label={`Play ${result.title}`} onClick={() => play(result)}>
                  {result.thumbnail && <img src={result.thumbnail} alt="" referrerPolicy="no-referrer" loading="lazy" />}
                  {result.duration > 0 && <span className="search-duration">{formatTime(result.duration)}</span>}
                  <span className="search-play">
                    <PlayIcon className="h-5 w-5" />
                  </span>
                </button>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => play(result)}>
                  <span className="block truncate text-[14px] font-medium" title={result.title}>
                    {result.title}
                  </span>
                  <span className="block truncate text-xs text-[var(--muted)]">
                    {result.channel || 'Unknown channel'}
                    {result.views ? ` · ${compact.format(result.views)} views` : ''}
                  </span>
                  {adding !== null && (
                    <span className="link-progress mt-2 block max-w-[220px]" data-indeterminate={adding === 0}>
                      <span style={{ width: adding === 0 ? undefined : `${Math.max(3, adding)}%` }} />
                    </span>
                  )}
                </button>
                {have && <span className="music-chip">In your library</span>}
                {adding !== null && <span className="text-xs text-[var(--muted)]">Adding</span>}
                <button
                  type="button"
                  className="music-btn"
                  aria-label={`Add ${result.title} to the queue`}
                  title="Add to the queue"
                  disabled={adding !== null}
                  onClick={() => {
                    const id = owned.get(result.id)
                    if (id) music.addToQueue([id])
                    else void music.addResult(result, 'queue')
                  }}
                >
                  <PlusIcon className="h-[18px] w-[18px]" />
                </button>
                <button
                  type="button"
                  className="search-add"
                  disabled={have || adding !== null}
                  onClick={() => void music.addResult(result, 'library')}
                >
                  {have ? 'Added' : 'Add to library'}
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
