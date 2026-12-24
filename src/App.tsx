import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MAX_TABS, searchName, searchTemplate } from '../shared/prefs'
import { DEFAULT_EQ } from '../shared/eq'
import type {
  Bookmark,
  BrowserState,
  EmberApi,
  Equalizer,
  FindState,
  HistoryItem,
  Preferences,
  Suggestion,
  Theme,
  Timeframe,
} from '../shared/types'
import { FireBar, ShieldBar } from './components/Bars'
import { BookmarkBar } from './components/BookmarkBar'
import { DownloadsBar } from './components/DownloadsBar'
import { EqualizerBar } from './components/EqualizerBar'
import { ErrorPage } from './components/ErrorPage'
import { FindBar } from './components/FindBar'
import {
  BackIcon,
  CloseIcon,
  EqualizerIcon,
  FindIcon,
  FlameIcon,
  ForwardIcon,
  HomeIcon,
  LibraryIcon,
  MaxIcon,
  MinIcon,
  MuteIcon,
  PlusIcon,
  ReloadIcon,
  RestoreIcon,
  SettingsIcon,
  ShieldIcon,
  StarIcon,
  StopIcon,
  VolumeIcon,
} from './components/icons'
import { startTabDrag } from './tabDrag'
import { TabPanel } from './components/TabPanel'
import { LibraryPanel } from './components/LibraryPanel'
import { NoteIcon } from './music/icons'
import { MiniPlayer } from './music/MiniPlayer'
import { MusicPage } from './music/MusicPage'
import { music, useMusicValue } from './music/store'
import type { MusicScreen } from './music/store'
import { NewTab } from './components/NewTab'
import { SettingsPanel } from './components/SettingsPanel'
import { Suggestions } from './components/Suggestions'
import { PANEL_WIDTH } from './constants'
import { applyChrome, applyTheme } from './theme'

const EMPTY_STATE: BrowserState = {
  tabs: [],
  activeTabId: null,
  blockedCount: 0,
  recentBlocks: [],
  historyCount: 0,
  downloads: [],
  bookmarked: false,
  zoom: 1,
}

const EMPTY_FIND: FindState = { active: 0, total: 0 }

const RANGE_LABEL: Record<Timeframe, string> = {
  '15m': 'the last 15 minutes',
  '1h': 'the last hour',
  '2h': 'the last 2 hours',
  '24h': 'the last 24 hours',
  all: 'everything stored',
}

type Panel = 'tabs' | 'settings' | 'library' | null

export function App({ initialTheme, initialPrefs }: { initialTheme: Theme; initialPrefs: Preferences }) {
  const ember = window.ember
  if (!ember) return <Missing />
  return <Browser ember={ember} initialTheme={initialTheme} initialPrefs={initialPrefs} />
}

function Browser({
  ember,
  initialTheme,
  initialPrefs,
}: {
  ember: EmberApi
  initialTheme: Theme
  initialPrefs: Preferences
}) {
  const [browser, setBrowser] = useState<BrowserState>(EMPTY_STATE)
  const [theme, setTheme] = useState(initialTheme)
  const [prefs, setPrefs] = useState(initialPrefs)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [fireOpen, setFireOpen] = useState(false)
  const [shieldOpen, setShieldOpen] = useState(false)
  const [eqOpen, setEqOpen] = useState(false)
  const [eq, setEq] = useState<Equalizer>(DEFAULT_EQ)
  const [panel, setPanel] = useState<Panel>(null)
  const [confirmAll, setConfirmAll] = useState(false)
  const [firing, setFiring] = useState<Timeframe | null>(null)
  const [fireMessage, setFireMessage] = useState<string | null>(null)
  const [maximized, setMaximized] = useState(false)
  const [blockText, setBlockText] = useState('')
  const [savedBlockText, setSavedBlockText] = useState('')
  const [blockNote, setBlockNote] = useState('')
  const [savingBlocks, setSavingBlocks] = useState(false)
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [recent, setRecent] = useState<HistoryItem[]>([])
  const [findOpen, setFindOpen] = useState(false)
  const [findNonce, setFindNonce] = useState(0)
  const [findQuery, setFindQuery] = useState('')
  const [findState, setFindState] = useState<FindState>(EMPTY_FIND)
  const [remote, setRemote] = useState<Suggestion[]>([])
  const [suggestIndex, setSuggestIndex] = useState(-1)
  const chromeRef = useRef<HTMLElement>(null)
  const playerRef = useRef<HTMLElement>(null)
  const hasTrack = useMusicValue((state) => state.index >= 0 && state.queue.length > 0)
  const musicScreen = useMusicValue((state) => state.screen)
  const urlRef = useRef<HTMLInputElement>(null)
  const loadingRef = useRef(false)
  const suggestToken = useRef(0)
  const eqFrame = useRef(0)
  const eqPending = useRef<Equalizer | null>(null)

  const active = browser.tabs.find((tab) => tab.id === browser.activeTabId) ?? null
  loadingRef.current = !!active?.loading
  const zoomed = Math.abs(browser.zoom - 1) > 0.02
  const secure = secureKind(active?.url ?? '')
  const canBookmark = !!active && !active.isNewTab && secure !== 'none'
  const musicActive = active?.page === 'music'
  const showMini = hasTrack && !(musicActive && musicScreen === 'playing')

  useEffect(() => {
    void music.init(ember.music)
  }, [ember])

  useEffect(() => {
    music.setEqualizer(eq)
  }, [eq])

  useEffect(() => {
    applyTheme(theme)
    ember.setTheme(theme)
  }, [ember, theme])

  useEffect(() => {
    applyChrome(prefs)
  }, [prefs])

  useEffect(() => {
    let alive = true
    void ember.getState().then((state) => {
      if (alive && state) setBrowser(state)
    })
    void ember.getBookmarks().then((items) => {
      if (alive) setBookmarks(items)
    })
    void ember.getEqualizer().then((saved) => {
      if (alive && saved) setEq(saved)
    })
    const offState = ember.onState(setBrowser)
    const offMax = ember.onMaximized(setMaximized)
    const offFocus = ember.onFocusUrl(() => {
      setEditing(true)
      urlRef.current?.focus()
      urlRef.current?.select()
    })
    const offFind = ember.onFind((result) => setFindState(result))
    const offFindRequest = ember.onFindRequest(() => {
      setFindOpen(true)
      setFindNonce((nonce) => nonce + 1)
      setFireOpen(false)
      setShieldOpen(false)
      setEqOpen(false)
    })
    const offTabs = ember.onTabs(() => {
      setFindOpen(false)
      setPanel((current) => current === 'tabs' ? null : 'tabs')
      setEditing(false)
      setFireOpen(false)
      setShieldOpen(false)
      setEqOpen(false)
    })
    const offLibrary = ember.onLibrary(() => {
      setPanel((current) => (current === 'library' ? null : 'library'))
      setFireOpen(false)
      setShieldOpen(false)
      setEqOpen(false)
    })
    const offBookmarks = ember.onBookmarks(setBookmarks)
    return () => {
      alive = false
      offState()
      offMax()
      offFocus()
      offFind()
      offFindRequest()
      offTabs()
      offLibrary()
      offBookmarks()
    }
  }, [ember])

  useEffect(() => {
    if (!editing) setDraft(active?.url ?? '')
  }, [active?.id, active?.url, editing])

  useEffect(() => {
    if (!active?.isNewTab) return
    let alive = true
    void ember.getHistory('').then((items) => {
      if (alive) setRecent(items.slice(0, 6))
    })
    return () => {
      alive = false
    }
  }, [ember, active?.isNewTab, browser.historyCount])

  useEffect(() => {
    if (panel !== 'settings') return
    let alive = true
    void ember.getBlocklist().then((domains) => {
      if (!alive) return
      const text = domains.join('\n')
      setBlockText(text)
      setSavedBlockText(text)
    })
    return () => {
      alive = false
    }
  }, [ember, panel])

  useEffect(() => {
    if (!editing) {
      setRemote([])
      setSuggestIndex(-1)
      return
    }
    const query = draft.trim()
    if (!query) {
      setRemote([])
      setSuggestIndex(-1)
      return
    }
    const token = suggestToken.current + 1
    suggestToken.current = token
    const timer = setTimeout(() => {
      void ember.suggest(query).then((rows) => {
        if (suggestToken.current === token) {
          setRemote(rows)
          setSuggestIndex(-1)
        }
      })
    }, 90)
    return () => clearTimeout(timer)
  }, [draft, editing, ember])

  useEffect(() => {
    if (!findOpen) return
    const timer = setTimeout(() => {
      ember.find(findQuery, true, false)
    }, 80)
    return () => clearTimeout(timer)
  }, [ember, findOpen, findQuery, browser.activeTabId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (findOpen) {
        setFindOpen(false)
        ember.stopFind()
        return
      }
      if (editing) {
        setEditing(false)
        urlRef.current?.blur()
        return
      }
      if (fireOpen || shieldOpen || eqOpen || panel) {
        setFireOpen(false)
        setShieldOpen(false)
        setEqOpen(false)
        setPanel(null)
        setConfirmAll(false)
        return
      }
      if (loadingRef.current) void ember.stop()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ember, findOpen, editing, fireOpen, shieldOpen, eqOpen, panel])

  useEffect(() => () => cancelAnimationFrame(eqFrame.current), [])

  useLayoutEffect(() => {
    const node = chromeRef.current
    if (!node) return
    const footer = playerRef.current
    const send = () => {
      ember.setInsets({
        top: Math.ceil(node.getBoundingClientRect().height),
        right: panel ? PANEL_WIDTH : 0,
        bottom: footer ? Math.ceil(footer.getBoundingClientRect().height) : 0,
        left: 0,
      })
    }
    send()
    const observer = new ResizeObserver(send)
    observer.observe(node)
    if (footer) observer.observe(footer)
    return () => observer.disconnect()
  }, [ember, panel, showMini])

  function openMusic(screen?: MusicScreen) {
    if (screen) music.show(screen)
    setPanel(null)
    void ember.openMusic()
  }

  useLayoutEffect(() => {
    chromeRef.current?.querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [browser.activeTabId, browser.tabs.length, active?.pinned])

  function openPanel(next: Exclude<Panel, null>) {
    setPanel((current) => (current === next ? null : next))
    setFireOpen(false)
    setShieldOpen(false)
    setEqOpen(false)
    setConfirmAll(false)
  }

  function changeEq(next: Equalizer) {
    setEq(next)
    eqPending.current = next
    if (eqFrame.current) return
    eqFrame.current = requestAnimationFrame(() => {
      eqFrame.current = 0
      if (eqPending.current) ember.setEqualizer(eqPending.current)
      eqPending.current = null
    })
  }

  function closeFind() {
    setFindOpen(false)
    ember.stopFind()
    setFindState(EMPTY_FIND)
  }

  async function updatePrefs(next: Preferences) {
    setPrefs(next)
    applyChrome(next)
    const saved = await ember.setPrefs(next)
    setPrefs(saved)
    applyChrome(saved)
    return saved
  }

  async function pickFire(timeframe: Timeframe) {
    if (timeframe === 'all' && !confirmAll) {
      setConfirmAll(true)
      return
    }
    setConfirmAll(false)
    setFiring(timeframe)
    setFireMessage(null)
    try {
      const result = await ember.fire(timeframe)
      const entries =
        result.historyRemoved === 1 ? '1 history entry' : `${result.historyRemoved.toLocaleString()} history entries`
      const scope =
        timeframe === 'all'
          ? 'Erased cookies, site data, and cache for every site.'
          : result.originsCleared === 0
            ? 'No sites from that range were stored.'
            : `Erased cookies and site data for ${result.originsCleared.toLocaleString()} ${result.originsCleared === 1 ? 'site' : 'sites'} from ${RANGE_LABEL[timeframe]}.`
      setFireMessage(`${scope} Removed ${entries}. Cache cleared.`)
    } catch {
      setFireMessage('Could not erase browsing data.')
    } finally {
      setFiring(null)
    }
  }

  async function saveBlocklist() {
    setSavingBlocks(true)
    try {
      const meaningful = blockText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
      const saved = await ember.setBlocklist(blockText.split(/\r?\n/))
      const text = saved.join('\n')
      setBlockText(text)
      setSavedBlockText(text)
      if (meaningful.length > 0 && saved.length === 0) {
        setBlockNote('Nothing saved. Use full domains such as ads.example.com.')
      } else if (meaningful.length !== saved.length) {
        setBlockNote(`Saved ${saved.length} domains. Invalid lines were dropped.`)
      } else if (saved.length === 0) {
        setBlockNote('Cleared your extra domains.')
      } else {
        setBlockNote(`Saved ${saved.length} domains.`)
      }
    } finally {
      setSavingBlocks(false)
    }
  }

  const trimmed = draft.trim()
  const searchRow: Suggestion | null = trimmed
    ? {
        kind: 'search',
        title: `Search ${searchName(prefs.search)} for "${trimmed.slice(0, 80)}"`,
        url: searchTemplate(prefs.search) + encodeURIComponent(trimmed),
        detail: searchName(prefs.search),
      }
    : null
  const looksLikeAddress =
    !!trimmed && !/\s/.test(trimmed) && (/^https?:\/\//i.test(trimmed) || /^[\w.-]+\.[a-z]{2,}/i.test(trimmed))
  const rows = searchRow ? (looksLikeAddress ? [...remote, searchRow] : [searchRow, ...remote]) : remote
  const showSuggestions = editing && rows.length > 0

  function choose(row: Suggestion) {
    setEditing(false)
    setRemote([])
    setSuggestIndex(-1)
    void ember.navigate(row.url)
    urlRef.current?.blur()
  }

  function go(input: string) {
    setEditing(false)
    setPanel(null)
    void ember.navigate(input)
  }

  return (
    <div className="flex h-full flex-col bg-[var(--bg)] text-[var(--text)]">
      <header ref={chromeRef} className="relative shrink-0 bg-[var(--chrome)]">
        <div className="drag flex h-[var(--row)] items-end gap-2 pl-3">
          <div className="mb-2 flex items-center gap-2 pr-1">
            <FlameIcon className="h-4 w-4 text-[var(--accent)]" />
            <span className="font-serif text-[17px] leading-none">Ember</span>
          </div>
          <div className="tabs drag mr-12 flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pb-1.5" role="tablist">
            {browser.tabs.map((tab, index) => {
              const selected = tab.id === browser.activeTabId
              return (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={selected}
                  tabIndex={0}
                  className="tab no-drag"
                  data-tab-id={tab.id}
                  data-active={selected}
                  onPointerDown={(event) => startTabDrag(event, ember)}
                  onDragStart={(event) => event.preventDefault()}
                  data-pinned={tab.pinned}
                  data-muted={tab.muted}
                  title={tab.sleeping ? 'Sleeping · ' + tab.title : tab.title}
                  onClick={() => void ember.switchTab(tab.id)}
                  onAuxClick={(event) => {
                    if (event.button === 1) void ember.closeTab(tab.id)
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    ember.showTabMenu(tab.id, event.clientX, event.clientY)
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return
                    if (event.ctrlKey && event.shiftKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                      event.preventDefault()
                      const target = browser.tabs[index + (event.key === 'ArrowLeft' ? -1 : 1)]
                      if (target && target.pinned === tab.pinned) {
                        const node = event.currentTarget
                        void ember.moveTab(tab.id, target.id).then(() => requestAnimationFrame(() => {
                          node.focus({ preventScroll: true })
                          node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                        }))
                      }
                    } else if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      void ember.switchTab(tab.id)
                    }
                  }}
                >
                  {tab.sleeping ? (
                    <span className="favicon text-xs text-[var(--muted)]" aria-label="Sleeping">Zz</span>
                  ) : tab.page === 'music' ? (
                    <NoteIcon className="favicon h-4 w-4 flex-none text-[var(--accent)]" />
                  ) : (
                    tab.favicon && <Favicon src={tab.favicon} />
                  )}
                  <span className="label min-w-0 flex-1 truncate text-left text-[13px]">{tab.title}</span>
                  {(tab.audible || tab.muted) && (
                    <span className="audio">{tab.muted ? <MuteIcon /> : <VolumeIcon />}</span>
                  )}
                  <button
                    type="button"
                    className="close"
                    aria-label={`Close ${tab.title}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      void ember.closeTab(tab.id)
                    }}
                  >
                    <CloseIcon />
                  </button>
                </div>
              )
            })}
            <button
              type="button"
              className="tab-add no-drag"
              aria-label="New tab"
              disabled={browser.tabs.length >= MAX_TABS}
              onClick={() => void ember.createTab()}
            >
              <PlusIcon />
            </button>
          </div>
          <button className="icon-btn no-drag mb-1 text-xs tabular-nums" title="Search tabs (Ctrl+Shift+A)"
            aria-label="Search tabs" aria-expanded={panel === 'tabs'} data-open={panel === 'tabs'}
            onClick={() => openPanel('tabs')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <rect x="3" y="6" width="15" height="14" rx="3" /><path d="M8 3h10a3 3 0 0 1 3 3v9M7 11l3.5 4 3.5-4" />
            </svg>
            {browser.tabs.length}
          </button>
          <div className="no-drag flex h-[var(--row)] self-start">
            <button type="button" className="win-btn" aria-label="Minimize" onClick={() => ember.minimize()}>
              <MinIcon />
            </button>
            <button
              type="button"
              className="win-btn"
              aria-label={maximized ? 'Restore' : 'Maximize'}
              onClick={() => ember.toggleMaximize()}
            >
              {maximized ? <RestoreIcon /> : <MaxIcon />}
            </button>
            <button type="button" className="win-btn close" aria-label="Close" onClick={() => ember.close()}>
              <CloseIcon />
            </button>
          </div>
        </div>
        {prefs.bookmarkBar && (
          <BookmarkBar items={bookmarks} onOpen={go} onNewTab={(url) => void ember.createTab(url)} />
        )}
        <div className="no-drag flex items-center gap-1.5 overflow-x-auto bg-[var(--elevated)] px-2 py-1.5">
          <button type="button" className="icon-btn" aria-label="Back" disabled={!active?.canGoBack} onClick={() => void ember.back()}>
            <BackIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Forward"
            disabled={!active?.canGoForward}
            onClick={() => void ember.forward()}
          >
            <ForwardIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={active?.loading ? 'Stop' : 'Reload'}
            onClick={() => void (active?.loading ? ember.stop() : ember.reload())}
          >
            {active?.loading ? <StopIcon /> : <ReloadIcon />}
          </button>
          <button type="button" className="icon-btn" aria-label="Home" title="Home" onClick={() => go('ember://newtab')}>
            <HomeIcon />
          </button>
          <form
            className="urlbar h-9 min-w-40 flex-1"
            onSubmit={(event) => {
              event.preventDefault()
              const picked = suggestIndex >= 0 ? rows[suggestIndex] : undefined
              if (picked) {
                choose(picked)
                return
              }
              setEditing(false)
              void ember.navigate(draft)
              urlRef.current?.blur()
            }}
          >
            {!editing && secure !== 'none' && (
              <span className="secure" data-kind={secure}>
                {secure === 'https' ? 'Secure' : 'Not secure'}
              </span>
            )}
            <input
              ref={urlRef}
              aria-label="Address"
              value={draft}
              placeholder={`Search ${searchName(prefs.search)} or enter an address`}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(event) => setDraft(event.target.value)}
              onFocus={(event) => {
                setEditing(true)
                event.currentTarget.select()
              }}
              onBlur={() => setEditing(false)}
              onKeyDown={(event) => {
                if (!showSuggestions) return
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setSuggestIndex((index) => Math.min(index + 1, rows.length - 1))
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setSuggestIndex((index) => Math.max(index - 1, -1))
                }
              }}
            />
            <button
              type="button"
              className="url-star"
              data-on={browser.bookmarked}
              aria-label={browser.bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
              aria-pressed={browser.bookmarked}
              disabled={!canBookmark}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void ember.toggleBookmark()}
            >
              <StarIcon filled={browser.bookmarked} />
            </button>
          </form>
          {zoomed && (
            <span className="zoom-group">
              <button type="button" aria-label="Zoom out" onClick={() => ember.zoom('out')}>
                −
              </button>
              <button type="button" aria-label="Reset zoom" onClick={() => ember.zoom('reset')}>
                {Math.round(browser.zoom * 100)}%
              </button>
              <button type="button" aria-label="Zoom in" onClick={() => ember.zoom('in')}>
                +
              </button>
            </span>
          )}
          <button
            type="button"
            className="icon-btn"
            data-open={shieldOpen}
            aria-expanded={shieldOpen}
            aria-label="Shield"
            title="Shield"
            onClick={() => {
              setShieldOpen((open) => !open)
              setFireOpen(false)
              setEqOpen(false)
              setConfirmAll(false)
            }}
          >
            <ShieldIcon />
            {browser.blockedCount > 0 && (
              <span className="text-xs font-semibold tabular-nums">{browser.blockedCount}</span>
            )}
          </button>
          <button type="button" className="fire-btn" data-open={fireOpen} aria-expanded={fireOpen} onClick={() => {
            setFireOpen((open) => !open)
            setShieldOpen(false)
            setEqOpen(false)
            setConfirmAll(false)
            setFireMessage(null)
          }}>
            <FlameIcon />
            Fire
          </button>
          <button
            type="button"
            className="icon-btn"
            data-open={eqOpen}
            aria-expanded={eqOpen}
            aria-label={eq.enabled ? 'Equalizer, on' : 'Equalizer'}
            title={eq.enabled ? 'Equalizer is on' : 'Equalizer'}
            onClick={() => {
              setEqOpen((open) => !open)
              setFireOpen(false)
              setShieldOpen(false)
              setConfirmAll(false)
            }}
          >
            <EqualizerIcon />
            {eq.enabled && !eqOpen && <span className="eq-dot" aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-btn"
            data-open={musicActive}
            aria-label="Music"
            title="Music"
            onClick={() => openMusic()}
          >
            <NoteIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            data-open={findOpen}
            aria-label="Find"
            title="Find"
            onClick={() => {
              if (findOpen) closeFind()
              else {
                setFindOpen(true)
                setFindNonce((nonce) => nonce + 1)
              }
            }}
          >
            <FindIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            data-open={panel === 'library'}
            aria-label="Library"
            title="Library"
            onClick={() => openPanel('library')}
          >
            <LibraryIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            data-open={panel === 'settings'}
            aria-expanded={panel === 'settings'}
            aria-label="Settings"
            onClick={() => openPanel('settings')}
          >
            <SettingsIcon />
          </button>
        </div>
        {showSuggestions && <Suggestions rows={rows} index={suggestIndex} onChoose={choose} />}
        {findOpen && (
          <FindBar
            key={findNonce}
            query={findQuery}
            result={findState}
            onQuery={setFindQuery}
            onNext={() => ember.find(findQuery, true, true)}
            onPrevious={() => ember.find(findQuery, false, true)}
            onClose={closeFind}
          />
        )}
        {fireOpen && (
          <FireBar confirmAll={confirmAll} firing={firing} message={fireMessage} onPick={(timeframe) => void pickFire(timeframe)} />
        )}
        {shieldOpen && <ShieldBar count={browser.blockedCount} recent={browser.recentBlocks} />}
        {eqOpen && <EqualizerBar eq={eq} onChange={changeEq} />}
        <DownloadsBar
          items={browser.downloads}
          onCancel={(id) => ember.cancelDownload(id)}
          onOpen={(id) => ember.openDownload(id)}
          onShow={(id) => ember.showDownload(id)}
          onClear={() => ember.clearDownloads()}
        />
        {active?.loading && (
          <div className="loading-bar" aria-hidden="true">
            <span />
          </div>
        )}
      </header>
      <main className="relative min-h-0 flex-1">
        {musicActive && <MusicPage panelOpen={panel !== null} panelWidth={PANEL_WIDTH} />}
        {active?.isNewTab && !musicActive && (
          <NewTab
            blockedCount={browser.blockedCount}
            historyCount={browser.historyCount}
            panelOpen={panel !== null}
            panelWidth={PANEL_WIDTH}
            searchLabel={searchName(prefs.search)}
            shortcuts={prefs.shortcuts}
            bookmarks={bookmarks}
            recent={recent}
            onNavigate={go}
          />
        )}
        {active?.error && (
          <ErrorPage
            message={active.error}
            url={active.url}
            canGoBack={active.canGoBack}
            panelOpen={panel !== null}
            panelWidth={PANEL_WIDTH}
            onRetry={() => void ember.reload()}
            onBack={() => void ember.back()}
          />
        )}
        {panel === 'tabs' && <TabPanel browser={browser} ember={ember} onClose={() => setPanel(null)} />}
        {panel === 'settings' && (
          <SettingsPanel
            theme={theme}
            prefs={prefs}
            blockText={blockText}
            savedBlockText={savedBlockText}
            blockNote={blockNote}
            saving={savingBlocks}
            onTheme={setTheme}
            onPrefs={updatePrefs}
            onBlockText={setBlockText}
            onSaveBlocklist={() => void saveBlocklist()}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'library' && (
          <LibraryPanel ember={ember} bookmarks={bookmarks} onOpen={go} onClose={() => setPanel(null)} />
        )}
      </main>
      {showMini && <MiniPlayer ref={playerRef} musicOpen={musicActive} onOpen={(screen) => openMusic(screen)} />}
    </div>
  )
}

function Favicon({ src }: { src: string }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      className="favicon h-4 w-4 flex-none rounded-sm"
      onError={() => setHidden(true)}
    />
  )
}

function secureKind(url: string): 'https' | 'http' | 'none' {
  try {
    const protocol = new URL(url).protocol
    if (protocol === 'https:') return 'https'
    if (protocol === 'http:') return 'http'
  } catch {
    return 'none'
  }
  return 'none'
}

function Missing() {
  return (
    <div className="flex h-full items-center justify-center bg-[var(--bg)] p-8 text-[var(--text)]">
      <p className="max-w-md text-center text-lg">Ember's shell is running outside Electron, so browsing is unavailable.</p>
    </div>
  )
}
