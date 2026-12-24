import { useEffect, useState } from 'react'
import { pageHost } from '../../shared/address'
import type { Bookmark, EmberApi, HistoryItem } from '../../shared/types'
import { PANEL_WIDTH } from '../constants'
import { formatWhen } from '../format'
import { CloseIcon } from './icons'

interface LibraryPanelProps {
  initialSection: 'history' | 'bookmarks'
  ember: EmberApi
  bookmarks: Bookmark[]
  onOpen: (url: string) => void
  onClose: () => void
}

export function LibraryPanel({ initialSection, ember, bookmarks, onOpen, onClose }: LibraryPanelProps) {
  const [section, setSection] = useState<'history' | 'bookmarks'>(initialSection)
  const [query, setQuery] = useState('')
  const [history, setHistory] = useState<HistoryItem[]>([])

  useEffect(() => {
    if (section !== 'history') return
    let alive = true
    const timer = setTimeout(() => {
      void ember.getHistory(query).then((items) => {
        if (alive) setHistory(items)
      })
    }, 80)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [ember, query, section])

  const needle = query.trim().toLowerCase()
  const shownBookmarks = bookmarks.filter((item) => {
    if (!needle) return true
    return item.title.toLowerCase().includes(needle) || item.url.toLowerCase().includes(needle)
  })

  return (
    <aside aria-label="Library"
      className="scroll line-l absolute inset-y-0 right-0 z-10 flex flex-col overflow-y-auto bg-[var(--chrome)]"
      style={{ width: PANEL_WIDTH }}
    >
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-base font-semibold">Library</h2>
        <button type="button" className="icon-btn" aria-label="Close library" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <div className="segments grid grid-cols-2 gap-2">
          <button
            type="button"
            className="choice text-center"
            data-on={section === 'history'}
            onClick={() => setSection('history')}
          >
            History
          </button>
          <button
            type="button"
            className="choice text-center"
            data-on={section === 'bookmarks'}
            onClick={() => setSection('bookmarks')}
          >
            Bookmarks
          </button>
        </div>
        <input
          className="field w-full"
          aria-label={section === 'history' ? 'Search history' : 'Search bookmarks'}
          value={query}
          placeholder={section === 'history' ? 'Search history' : 'Search bookmarks'}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
        />
        {section === 'history' ? (
          <HistoryList
            items={history}
            onOpen={onOpen}
            onRemove={(url) => {
              void ember.removeHistory(url)
              setHistory((items) => items.filter((item) => item.url !== url))
            }}
          />
        ) : (
          <BookmarkList
            items={shownBookmarks}
            onOpen={onOpen}
            onRemove={(id) => {
              void ember.removeBookmark(id)
            }}
          />
        )}
        {section === 'history' && (
          <p className="text-xs text-[var(--muted)]">Fire erases history along with cookies and site data.</p>
        )}
      </div>
    </aside>
  )
}

function HistoryList({
  items,
  onOpen,
  onRemove,
}: {
  items: HistoryItem[]
  onOpen: (url: string) => void
  onRemove: (url: string) => void
}) {
  if (items.length === 0) return <p className="empty-note">No visits to show.</p>
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={`${item.timestamp}-${item.url}`} className="flex items-center gap-2">
          <button type="button" className="min-w-0 flex-1 py-1.5 text-left" onClick={() => onOpen(item.url)}>
            <span className="block truncate text-sm">{item.title}</span>
            <span className="block truncate text-xs text-[var(--muted)]">
              {pageHost(item.url)} · {formatWhen(item.timestamp)}
            </span>
          </button>
          <button type="button" className="linkish" onClick={() => onRemove(item.url)}>
            Remove
          </button>
        </li>
      ))}
    </ul>
  )
}

function BookmarkList({
  items,
  onOpen,
  onRemove,
}: {
  items: Bookmark[]
  onOpen: (url: string) => void
  onRemove: (id: string) => void
}) {
  if (items.length === 0) return <p className="empty-note">No bookmarks to show. Star a page to save it here.</p>
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-2">
          <button type="button" className="min-w-0 flex-1 py-1.5 text-left" onClick={() => onOpen(item.url)}>
            <span className="block truncate text-sm">{item.title}</span>
            <span className="block truncate text-xs text-[var(--muted)]">{pageHost(item.url)}</span>
          </button>
          <button type="button" className="linkish" onClick={() => onRemove(item.id)}>
            Remove
          </button>
        </li>
      ))}
    </ul>
  )
}
