import { useEffect, useRef, useState } from 'react'
import { pageHost } from '../../shared/address'
import type { BrowserState, EmberApi } from '../../shared/types'
import { PANEL_WIDTH } from '../constants'
import { CloseIcon, FindIcon } from './icons'

interface Props {
  browser: BrowserState
  ember: EmberApi
  onClose: () => void
}

export function TabPanel({ browser, ember, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [confirm, setConfirm] = useState<string | null>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const phrase = query.toLowerCase().trim()
  const terms = phrase.split(/\s+/)
  function rank(title: string) {
    const text = title.toLowerCase()
    return text === phrase ? 0 : text.includes(phrase) ? 1 : 2
  }
  const matches = browser.tabs.filter((tab) => {
    const text = [tab.title, tab.url, tab.pinned && 'pinned', tab.audible && 'playing', tab.muted && 'muted', tab.sleeping && 'sleeping']
      .filter(Boolean).join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  })
  if (phrase) matches.sort((a, b) => rank(a.title) - rank(b.title))
  const focus = Math.min(cursor, matches.length - 1)
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [focus, query])

  function visit(id: string) {
    void ember.switchTab(id)
    onClose()
  }

  return (
    <aside aria-label="Tab manager" className="absolute inset-y-0 right-0 z-10 flex flex-col line-l bg-[var(--chrome)]"
      style={{ width: PANEL_WIDTH }}>
      <div className="flex items-center justify-between px-4 pt-3">
        <h2 className="font-semibold">Open tabs <span className="ml-1 text-[var(--muted)]">{browser.tabs.length}</span></h2>
        <button className="icon-btn" aria-label="Close tab manager" onClick={onClose}><CloseIcon /></button>
      </div>
      <label className="urlbar mx-4 my-3 h-10">
        <FindIcon className="h-4 w-4" />
        <input autoFocus aria-label="Search open tabs" placeholder="Search title, address or status" value={query}
          onChange={(event) => { setQuery(event.target.value); setCursor(0); setConfirm(null) }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && matches[focus]) visit(matches[focus].id)
            if (matches.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
              event.preventDefault()
              setCursor((focus + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
            }
          }} />
      </label>
      <div className="scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {!matches.length && <p role="status" className="p-3 text-sm">No open tabs match your search.</p>}
        {matches.map((tab, index) => (
          <section key={tab.id} className="tab-card" data-selected={index === focus}>
            <div className="flex items-center gap-1">
              <button ref={index === focus ? selected : null} className="min-w-0 flex-1 text-left"
                title={tab.url || tab.title} onClick={() => visit(tab.id)}>
                <span className="block truncate text-sm font-semibold">{tab.title}</span>
                <span className="block truncate text-xs text-[var(--muted)]">
                  {[tab.id === browser.activeTabId && 'Current', tab.pinned && 'Pinned', tab.sleeping && 'Sleeping',
                    tab.muted ? 'Muted' : tab.audible && 'Playing', tab.url ? pageHost(tab.url) : 'Ember'].filter(Boolean).join(' · ')}
                </span>
              </button>
              <button className="icon-btn" aria-label={'Close ' + tab.title} onClick={() => void ember.closeTab(tab.id)}><CloseIcon /></button>
            </div>
            <div className="mt-2 flex gap-4 text-xs text-[var(--accent)]">
              <button onClick={() => void ember.pinTab(tab.id)}>{tab.pinned ? 'Unpin' : 'Pin'}</button>
              {!tab.isNewTab && <button onClick={() => void ember.muteTab(tab.id)}>{tab.muted ? 'Unmute' : 'Mute'}</button>}
              {tab.canSleep && <button onClick={() => setConfirm(tab.id)}>Sleep</button>}
            </div>
            {confirm === tab.id && tab.canSleep && (
              <div className="mt-3 text-xs">
                Sleeping frees memory. Reopening reloads the page and loses unsaved changes and tab history.
                <div className="mt-2 flex gap-4 font-semibold">
                  <button onClick={() => setConfirm(null)}>Cancel</button>
                  <button className="text-[var(--accent)]" onClick={() => { setConfirm(null); void ember.sleepTab(tab.id) }}>Sleep tab</button>
                </div>
              </div>
            )}
          </section>
        ))}
      </div>
      <p className="line-t p-4 text-xs text-[var(--muted)]">↑ ↓ Select · Enter Open · Esc Close</p>
    </aside>
  )
}
