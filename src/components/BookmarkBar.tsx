import type { Bookmark } from '../../shared/types'

interface BookmarkBarProps {
  items: Bookmark[]
  onOpen: (url: string) => void
  onNewTab: (url: string) => void
}

export function BookmarkBar({ items, onOpen, onNewTab }: BookmarkBarProps) {
  if (items.length === 0) return null
  return (
    <div className="bookmark-bar no-drag">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          title={item.url}
          onClick={() => onOpen(item.url)}
          onAuxClick={(event) => {
            if (event.button === 1) onNewTab(item.url)
          }}
        >
          {item.title}
        </button>
      ))}
    </div>
  )
}
