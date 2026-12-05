import { pageHost } from '../../shared/address'
import type { Bookmark, HistoryItem, Shortcut } from '../../shared/types'
import { formatWhen } from '../format'

interface NewTabProps {
  blockedCount: number
  historyCount: number
  panelOpen: boolean
  panelWidth: number
  searchLabel: string
  shortcuts: Shortcut[]
  bookmarks: Bookmark[]
  recent: HistoryItem[]
  onNavigate: (value: string) => void
}

export function NewTab({
  blockedCount,
  historyCount,
  panelOpen,
  panelWidth,
  searchLabel,
  shortcuts,
  bookmarks,
  recent,
  onNavigate,
}: NewTabProps) {
  const links = shortcuts ?? []
  const saved = bookmarks ?? []
  const visits = recent ?? []
  return (
    <div
      className="scroll flex h-full justify-center overflow-y-auto px-8 py-16"
      style={{
        paddingRight: panelOpen ? panelWidth + 32 : undefined,
        background:
          'radial-gradient(900px 380px at 50% -10%, color-mix(in srgb, var(--accent) 26%, transparent), transparent 62%), var(--bg)',
      }}
    >
      <div className="w-full max-w-xl">
        <p className="kicker">Private browser</p>
        <h1 className="mt-3 font-serif text-6xl leading-none">Ember</h1>
        <p className="mt-4 max-w-md text-lg text-[var(--muted)]">Pages stay in this window until you burn them away.</p>
        <form
          className="urlbar mt-8 h-12"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const value = String(data.get('query') ?? '')
            if (value.trim()) onNavigate(value)
            event.currentTarget.reset()
          }}
        >
          <input
            name="query"
            aria-label="Search or enter an address"
            placeholder={`Search ${searchLabel} or enter an address`}
            spellCheck={false}
            autoComplete="off"
          />
        </form>
        {links.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-2 min-[720px]:grid-cols-3">
            {links.map((shortcut, index) => (
              <button
                key={`${shortcut.url}-${index}`}
                type="button"
                className="choice"
                onClick={() => onNavigate(shortcut.url)}
              >
                <span className="block truncate text-sm font-semibold">{shortcut.label}</span>
                <span className="mt-1 block truncate text-xs text-[var(--muted)]">{pageHost(shortcut.url)}</span>
              </button>
            ))}
          </div>
        )}
        {visits.length > 0 && (
          <section className="mt-8">
            <p className="kicker">Recent</p>
            <div className="mt-3 flex flex-col">
              {visits.map((item) => (
                <button
                  key={item.url}
                  type="button"
                  className="flex items-baseline justify-between gap-3 py-2 text-left"
                  onClick={() => onNavigate(item.url)}
                >
                  <span className="min-w-0 truncate text-sm">{item.title}</span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">{formatWhen(item.timestamp)}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {saved.length > 0 && (
          <section className="mt-6">
            <p className="kicker">Bookmarks</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {saved.slice(0, 8).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="rounded-full bg-[color-mix(in_srgb,var(--text)_6%,transparent)] px-3 py-1.5 text-sm"
                  onClick={() => onNavigate(item.url)}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </section>
        )}
        <p className="mt-10 text-sm text-[var(--muted)]">
          <span className="font-medium text-[var(--text)]">{blockedCount.toLocaleString()}</span> trackers stopped
          <span className="px-2">·</span>
          <span className="font-medium text-[var(--text)]">{historyCount.toLocaleString()}</span> history entries
        </p>
        <p className="mt-3 text-sm text-[var(--muted)]">
          Ctrl+L address · Ctrl+T new tab · Ctrl+F find · Ctrl+D bookmark · Ctrl+H library
        </p>
      </div>
    </div>
  )
}
