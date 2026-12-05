import { useEffect, useRef } from 'react'
import type { FindState } from '../../shared/types'
import { CloseIcon } from './icons'

interface FindBarProps {
  query: string
  result: FindState
  onQuery: (value: string) => void
  onNext: () => void
  onPrevious: () => void
  onClose: () => void
}

export function FindBar({ query, result, onQuery, onNext, onPrevious, onClose }: FindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const count =
    !query.trim() ? '' : result.total === 0 ? 'No matches' : `${result.active.toLocaleString()} / ${result.total.toLocaleString()}`

  return (
    <form
      className="findbar no-drag line-t"
      onSubmit={(event) => {
        event.preventDefault()
        onNext()
      }}
    >
      <input
        ref={inputRef}
        aria-label="Find on page"
        value={query}
        placeholder="Find on page"
        spellCheck={false}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.shiftKey) {
            event.preventDefault()
            onPrevious()
          }
        }}
      />
      <span className="w-24 shrink-0 text-right text-xs text-[var(--muted)] tabular-nums">{count}</span>
      <button type="button" className="choice text-center" onClick={onPrevious}>
        Previous
      </button>
      <button type="submit" className="choice text-center">
        Next
      </button>
      <button type="button" className="icon-btn" aria-label="Close find" onClick={onClose}>
        <CloseIcon />
      </button>
    </form>
  )
}
