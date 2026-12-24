import { useRef, useState } from 'react'
import { pageHost } from '../../shared/address'
import { searchName, sanitizeShortcuts } from '../../shared/prefs'
import type { Preferences, Shortcut } from '../../shared/types'
import { PANEL_WIDTH } from '../constants'
import { CloseIcon, EmberMark, FindIcon, PlusIcon, ShieldIcon, StarIcon } from './icons'

interface NewTabProps {
  blockedCount: number
  historyCount: number
  panelOpen: boolean
  prefs: Preferences
  onPrefs: (prefs: Preferences) => Promise<Preferences>
  onNavigate: (value: string) => void
  onPanel: (panel: 'settings' | 'library' | 'bookmarks') => void
  onShield: () => void
}

function SiteIcon({ shortcut }: { shortcut: Shortcut }) {
  const host = pageHost(shortcut.url)
  if (host === 'wikipedia.org') return <span className="site-wiki">W</span>
  if (host === 'developer.mozilla.org') return <span className="site-mdn">M<span>_</span></span>
  if (host === 'duckduckgo.com') return (
    <svg viewBox="0 0 32 32" width="29" height="29" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="#e95735" />
      <path fill="white" d="M11 30q3-6-2-14Q4 6 16 6c7 0 7 10 4 12l2 11q-5 3-11 1"/>
      <circle cx="14" cy="12" r="1.4" fill="#24313f"/><circle cx="20" cy="11" r="1" fill="#24313f"/>
      <path d="M15 16c4-2 10-3 13-2 0 3-7 3-10 4q4 1 7 0c-2 4-12 3-10-2" fill="#ffa629"/>
      <path d="M12 23l11 4v-5l-11 6" fill="#42ae38"/>
    </svg>
  )
  return <span>{shortcut.label.slice(0, 1).toUpperCase()}</span>
}

function AddShortcut({ onAdd }: { onAdd: (shortcut: Shortcut) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  return <>
    <button className="quick-link" onClick={() => { setError(''); dialog.current?.showModal() }}>
      <span className="quick-icon add"><PlusIcon className="h-6 w-6" /></span>
      <span>Add shortcut</span>
    </button>
    <dialog ref={dialog} className="shortcut-dialog" aria-labelledby="add-heading" onKeyDown={e => e.stopPropagation()}>
      <form onSubmit={async event => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        const url = String(data.get('url')).trim()
        const [link] = sanitizeShortcuts([{ label: data.get('label'), url: url.includes('://') ? url : 'https://' + url }])
        if (!link) return setError('Enter a valid website address.')
        try {
          await onAdd(link)
          dialog.current?.close()
          form.reset()
        } catch { setError('Could not save this shortcut. Try again.') }
      }}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold" id="add-heading">Add shortcut</h2>
          <button type="button" className="icon-btn" aria-label="Close dialog" onClick={() => dialog.current?.close()}><CloseIcon /></button>
        </div>
        <label>Name<input className="field" name="label" maxLength={32} placeholder="Website name" /></label>
        <label>Address<input className="field" name="url" required maxLength={2000} placeholder="example.com" spellCheck={false} /></label>
        {error && <p role="alert" className="text-sm">{error}</p>}
        <button className="fire-btn justify-center">Save shortcut</button>
      </form>
    </dialog>
  </>
}

export function NewTab({ blockedCount, historyCount, panelOpen, prefs, onPrefs, onNavigate, onPanel, onShield }: NewTabProps) {
  const { shortcuts, wallpaper } = prefs
  return (
    <div className="home" data-scene={wallpaper} style={{ right: panelOpen ? PANEL_WIDTH : 0 }}>
      <div className="home-scroll scroll">
        <div className="home-layout">
          <nav className="home-top" aria-label="Library shortcuts">
            <button onClick={() => onPanel('library')} title={historyCount + ' history entries · Ctrl+H'}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v5h5M3 9a9 9 0 1 1 .6 7M12 7v5l3 2"/></svg>History
            </button>
            <button onClick={() => onPanel('bookmarks')}><StarIcon />Bookmarks</button>
          </nav>
          <section className="launch">
            <h1><EmberMark />Ember</h1>
            <form className="launch-search" role="search" onSubmit={event => {
              event.preventDefault()
              const value = String(new FormData(event.currentTarget).get('query') ?? '').trim()
              if (value) onNavigate(value)
            }}>
              <FindIcon />
              <input name="query" aria-label="Search or enter an address" placeholder={'Search ' + searchName(prefs.search) + ' or enter an address'}
                spellCheck={false} autoComplete="off" />
              <button aria-label="Go" type="submit">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
              </button>
            </form>
            <div className="quick-links">
              {shortcuts.map((shortcut, index) => (
                <button key={index} className="quick-link" title={shortcut.url} onClick={() => onNavigate(shortcut.url)}
                  onAuxClick={e => { if (e.button === 1) void window.ember?.createTab(shortcut.url) }}>
                  <span className="quick-icon" aria-hidden="true"><SiteIcon shortcut={shortcut} /></span>
                  <span className="truncate">{shortcut.label}</span>
                </button>
              ))}
              {shortcuts.length < 8 && !panelOpen && <AddShortcut onAdd={async shortcut => {
                await onPrefs({ ...prefs, shortcuts: [...shortcuts, shortcut] })
              }} />}
            </div>
          </section>
          <footer className="home-footer">
            <button onClick={onShield} title="View Shield activity for this session">
              <ShieldIcon />{blockedCount ? blockedCount.toLocaleString() + ' blocked' : 'Shield active'}
            </button>
            <button onClick={() => onPanel('settings')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h6m5 0h7M3 17h10m5 0h3"/><circle cx="11.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg>
              Customize
            </button>
          </footer>
        </div>
      </div>
    </div>
  )
}
