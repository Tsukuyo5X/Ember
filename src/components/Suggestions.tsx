import type { Suggestion } from '../../shared/types'

interface SuggestionsProps {
  rows: Suggestion[]
  index: number
  onChoose: (row: Suggestion) => void
}

const KIND: Record<Suggestion['kind'], string> = {
  search: 'Search',
  bookmark: 'Bookmark',
  history: 'History',
}

export function Suggestions({ rows, index, onChoose }: SuggestionsProps) {
  if (rows.length === 0) return null
  return (
    <div className="suggest no-drag line-t" onMouseDown={(event) => event.preventDefault()}>
      {rows.map((row, rowIndex) => (
        <button
          key={`${row.kind}-${row.url}`}
          type="button"
          data-on={rowIndex === index}
          onClick={() => onChoose(row)}
        >
          <span className="min-w-0 flex-1 truncate text-sm">{row.title}</span>
          <span className="shrink-0 text-xs text-[var(--muted)]">
            {KIND[row.kind]}
            {row.kind === 'search' ? '' : ` · ${row.detail}`}
          </span>
        </button>
      ))}
    </div>
  )
}
