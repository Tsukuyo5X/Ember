import type { Timeframe } from '../../shared/types'

const CHOICES: Array<{ id: Timeframe; label: string; detail: string }> = [
  { id: '15m', label: 'Last 15 min', detail: 'Recent cookies and history' },
  { id: '1h', label: 'Last hour', detail: 'The last 60 minutes' },
  { id: '2h', label: 'Last 2 hours', detail: 'A short browsing stretch' },
  { id: '24h', label: 'Last 24 hours', detail: 'Everything from today' },
  { id: 'all', label: 'Everything', detail: 'All stored browsing data' },
]

interface FireBarProps {
  confirmAll: boolean
  firing: Timeframe | null
  message: string | null
  onPick: (timeframe: Timeframe) => void
}

export function FireBar({ confirmAll, firing, message, onPick }: FireBarProps) {
  return (
    <div className="line-t bg-[var(--bg)] px-3 py-3">
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-sm font-semibold">Erase local traces</p>
        <p className="text-xs text-[var(--muted)]">
          Clears history for the selected period, site data for sites visited then, and the entire cache. Open tabs can save new data.
        </p>
      </div>
      {message && (
        <p className="mt-2 text-sm" role="status">
          {message}
        </p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2 min-[900px]:grid-cols-5">
        {CHOICES.map((choice) => {
          const danger = choice.id === 'all'
          const armed = danger && confirmAll
          return (
            <button
              key={choice.id}
              type="button"
              className="choice"
              data-danger={danger}
              data-on={armed}
              disabled={firing !== null}
              onClick={() => onPick(choice.id)}
            >
              <span className="block text-sm font-semibold">
                {firing === choice.id ? 'Erasing' : armed ? 'Confirm erase all' : choice.label}
              </span>
              <span className="mt-1 block text-xs text-[var(--muted)]">{choice.detail}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ShieldBar({ count, recent }: { count: number; recent: string[] }) {
  return (
    <div className="line-t px-3 py-3">
      <p className="text-sm font-semibold">Shield is on</p>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Ads and trackers are refused as they load.{' '}
        {count === 0 ? 'Nothing has been stopped yet this session.' : `${count.toLocaleString()} requests stopped this session.`}
      </p>
      {recent.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {recent.map((host) => (
            <li key={host} className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--muted)]">
              {host}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
