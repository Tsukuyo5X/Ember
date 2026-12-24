import type { Timeframe } from '../../shared/types'

import { FlameIcon, ShieldIcon } from './icons'

const CHOICES: Array<{ id: Timeframe; label: string }> = [
  { id: '15m', label: 'Last 15 min' },
  { id: '1h', label: 'Last hour' },
  { id: '2h', label: 'Last 2 hours' },
  { id: '24h', label: 'Last 24 hours' },
  { id: 'all', label: 'Everything' },
]

interface FireBarProps {
  confirmAll: boolean
  firing: Timeframe | null
  message: string | null
  onPick: (timeframe: Timeframe) => void
}

export function FireBar({ confirmAll, firing, message, onPick }: FireBarProps) {
  return (
    <div className="action-bar line-t">
      <div className="bar-caption">
        <FlameIcon />
        <div>
          <h2>Clear browsing data</h2>
          <p>Select a period to clear history and site data. This also clears the entire cache. Open tabs can save new data.</p>
        </div>
      </div>
      {message && (
        <p className="mt-2 text-sm" role="status">
          {message}
        </p>
      )}
      <div className="mt-3 grid grid-cols-5 gap-2">
        {CHOICES.map((choice) => {
          const danger = choice.id === 'all'
          const armed = danger && confirmAll
          return (
            <button
              key={choice.id}
              type="button"
              className="choice text-center"
              data-danger={danger}
              data-on={armed}
              disabled={firing !== null}
              onClick={() => onPick(choice.id)}
            >
              <span className="block text-sm font-semibold">
                {firing === choice.id ? 'Erasing' : armed ? 'Confirm erase all' : choice.label}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ShieldBar({ count, recent }: { count: number; recent: string[] }) {
  return (
    <div className="action-bar shield-bar line-t">
      <div className="bar-caption">
        <ShieldIcon />
        <div>
          <h2>Shield is on</h2>
          <p>Ember blocks known advertising and tracking domains. {count.toLocaleString()} requests blocked this session.</p>
        </div>
      </div>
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
