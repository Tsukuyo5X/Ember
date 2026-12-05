import type { DownloadState } from '../../shared/types'
import { formatBytes } from '../format'

interface DownloadsBarProps {
  items: DownloadState[]
  onCancel: (id: string) => void
  onOpen: (id: string) => void
  onShow: (id: string) => void
  onClear: () => void
}

function status(item: DownloadState): string {
  if (item.state === 'completed') return formatBytes(item.total || item.received)
  if (item.state === 'cancelled') return 'Cancelled'
  if (item.state === 'interrupted') return 'Interrupted'
  if (item.total > 0) return `${formatBytes(item.received)} of ${formatBytes(item.total)}`
  return formatBytes(item.received)
}

export function DownloadsBar({ items, onCancel, onOpen, onShow, onClear }: DownloadsBarProps) {
  if (items.length === 0) return null
  const finished = items.some((item) => item.state !== 'progressing')
  return (
    <div className="downloads no-drag line-t">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Downloads</p>
        {finished && (
          <button type="button" className="linkish" onClick={onClear}>
            Clear finished
          </button>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const percent = item.total > 0 ? Math.max(4, Math.min(100, (item.received / item.total) * 100)) : 35
          return (
            <li key={item.id}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 flex-1 truncate text-sm">{item.filename}</span>
                <span className="shrink-0 text-xs text-[var(--muted)]">{status(item)}</span>
              </div>
              {item.state === 'progressing' && (
                <div className="progress mt-1.5" aria-hidden="true">
                  <span style={{ width: `${percent}%` }} />
                </div>
              )}
              <div className="mt-1 flex gap-3">
                {item.state === 'progressing' && (
                  <button type="button" className="linkish" onClick={() => onCancel(item.id)}>
                    Cancel
                  </button>
                )}
                {item.state === 'completed' && (
                  <button type="button" className="linkish" onClick={() => onOpen(item.id)}>
                    Open
                  </button>
                )}
                {item.state !== 'progressing' && (
                  <button type="button" className="linkish" onClick={() => onShow(item.id)}>
                    Show in folder
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
