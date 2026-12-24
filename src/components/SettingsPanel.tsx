import { useState } from 'react'
import { BUILTIN_DOMAIN_COUNT } from '../../shared/blocklist'
import { version } from '../../package.json'
import { SEARCH_ENGINES, TEXT_SIZES, sanitizeShortcuts } from '../../shared/prefs'
import { PRESETS, themesMatch } from '../../shared/theme'
import type { Preferences, Shortcut, Theme } from '../../shared/types'
import { PANEL_WIDTH, TAB_SHAPES } from '../constants'
import { CloseIcon } from './icons'

interface SettingsPanelProps {
  theme: Theme
  prefs: Preferences
  blockText: string
  savedBlockText: string
  blockNote: string
  saving: boolean
  onTheme: (theme: Theme) => void
  onPrefs: (prefs: Preferences) => Promise<Preferences>
  onBlockText: (value: string) => void
  onSaveBlocklist: () => void
  onClose: () => void
}

const COLOR_FIELDS: Array<{ key: keyof Theme; label: string }> = [
  { key: 'bg', label: 'Background' },
  { key: 'chrome', label: 'Chrome' },
  { key: 'elevated', label: 'Panels' },
  { key: 'text', label: 'Text' },
  { key: 'muted', label: 'Muted text' },
  { key: 'accent', label: 'Accent' },
]

export function SettingsPanel({
  theme,
  prefs,
  blockText,
  savedBlockText,
  blockNote,
  saving,
  onTheme,
  onPrefs,
  onBlockText,
  onSaveBlocklist,
  onClose,
}: SettingsPanelProps) {
  const [shortcuts, setShortcuts] = useState<Shortcut[]>(prefs.shortcuts)
  const [shortcutNote, setShortcutNote] = useState('')
  const dirtyBlocks = blockText !== savedBlockText
  const dirtyShortcuts = JSON.stringify(shortcuts) !== JSON.stringify(prefs.shortcuts)

  function updateShortcut(index: number, patch: Partial<Shortcut>) {
    setShortcuts((items) => items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)))
    setShortcutNote('')
  }

  async function saveShortcuts() {
    const cleaned = shortcuts
      .map((item) => ({ label: item.label.trim(), url: item.url.trim() }))
      .filter((item) => item.label || item.url)
    if (sanitizeShortcuts(cleaned).length !== cleaned.length) {
      setShortcutNote('Use a full http or https address.')
      return
    }
    const saved = await onPrefs({ ...prefs, shortcuts: cleaned })
    setShortcuts(saved.shortcuts)
    setShortcutNote(saved.shortcuts.length === 0 ? 'Shortcuts cleared.' : `Saved ${saved.shortcuts.length} shortcuts.`)
  }

  return (
    <aside aria-label="Settings"
      className="scroll line-l absolute inset-y-0 right-0 z-10 flex flex-col overflow-y-auto bg-[var(--chrome)]"
      style={{ width: PANEL_WIDTH }}
    >
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-base font-semibold">Settings</h2>
        <button type="button" className="icon-btn" aria-label="Close settings" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="preferences flex flex-col gap-6 px-4 pb-6">
        <section>
          <p className="kicker">Color theme</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="choice swatch"
                aria-pressed={themesMatch(theme, preset.theme)}
                data-on={themesMatch(theme, preset.theme)}
                onClick={() => onTheme(preset.theme)}
              >
                <span style={{background:preset.theme.bg, borderColor:preset.theme.elevated}}>
                  <i style={{background:preset.theme.accent}} />
                  <i style={{background:preset.theme.text}} />
                </span>
                {preset.name}
              </button>
            ))}
          </div>
        </section>
        <section>
          <p className="kicker">New tab background</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(['dusk','plain'] as const).map(wallpaper =>
              <button className="choice scene-option" key={wallpaper} data-on={prefs.wallpaper === wallpaper}
                aria-pressed={prefs.wallpaper === wallpaper} onClick={() => void onPrefs({ ...prefs, wallpaper })}>
                <span data-scene={wallpaper} />{wallpaper === 'dusk' ? 'Ember Lake' : 'Solid color'}
              </button>
            )}
          </div>
        </section>
        <details className="custom-colors">
          <summary>Custom colors</summary>
          {COLOR_FIELDS.map((field) => {
            const value = theme[field.key]
            if (typeof value !== 'string') return null
            return (
              <label key={field.key} className="flex items-center justify-between gap-3 text-sm">
                <span>{field.label}</span>
                <span className="flex items-center gap-2 text-xs text-[var(--muted)]">
                  {value}
                  <input
                    className="color-input"
                    type="color"
                    value={value}
                    aria-label={field.label}
                    onChange={(event) => onTheme({ ...theme, [field.key]: event.target.value })}
                  />
                </span>
              </label>
            )
          })}
        </details>
        <section>
          <p className="kicker">Tab shape</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {TAB_SHAPES.map((shape) => (
              <button
                key={shape.id}
                type="button"
                className="choice text-center"
                data-on={theme.tabRadius === shape.radius}
                onClick={() => onTheme({ ...theme, tabRadius: shape.radius })}
              >
                {shape.label}
              </button>
            ))}
          </div>
        </section>
        <section>
          <p className="kicker">Layout</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              className="choice text-center"
              data-on={prefs.density === 'comfortable'}
              onClick={() => void onPrefs({ ...prefs, density: 'comfortable' })}
            >
              Comfortable
            </button>
            <button
              type="button"
              className="choice text-center"
              data-on={prefs.density === 'compact'}
              onClick={() => void onPrefs({ ...prefs, density: 'compact' })}
            >
              Compact
            </button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {TEXT_SIZES.map((size) => (
              <button
                key={size.id}
                type="button"
                className="choice text-center"
                data-on={prefs.textSize === size.id}
                onClick={() => void onPrefs({ ...prefs, textSize: size.id })}
              >
                {size.label}
              </button>
            ))}
          </div>
        </section>
        <section>
          <p className="kicker">Search</p>
          <div className="mt-3 flex flex-col gap-2">
            {SEARCH_ENGINES.map((engine) => (
              <button
                key={engine.id}
                type="button"
                className="choice"
                data-on={prefs.search === engine.id}
                onClick={() => void onPrefs({ ...prefs, search: engine.id })}
              >
                {engine.name}
              </button>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-2">
          <p className="kicker">Browsing</p>
          <Toggle
            on={prefs.bookmarkBar}
            label="Bookmark bar"
            detail="Show saved pages under the tab strip."
            onClick={() => void onPrefs({ ...prefs, bookmarkBar: !prefs.bookmarkBar })}
          />
          <Toggle
            on={prefs.restoreSession}
            label="Restore tabs"
            detail="Save web tabs on this device. Only the selected page loads at startup. Turning this off removes the saved list."
            onClick={() => void onPrefs({ ...prefs, restoreSession: !prefs.restoreSession })}
          />
          <Toggle
            on={prefs.httpsOnly}
            label="HTTPS only"
            detail="Upgrade public web visits to HTTPS. This machine and private network addresses stay as they are."
            onClick={() => void onPrefs({ ...prefs, httpsOnly: !prefs.httpsOnly })}
          />
        </section>
        <section>
          <p className="kicker">New tab shortcuts</p>
          <div className="mt-3 flex flex-col gap-2">
            {shortcuts.map((shortcut, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  className="field w-24 shrink-0"
                  aria-label="Shortcut name"
                  value={shortcut.label}
                  placeholder="Name"
                  onChange={(event) => updateShortcut(index, { label: event.target.value })}
                />
                <input
                  className="field w-0 min-w-0 flex-1"
                  aria-label="Shortcut address"
                  value={shortcut.url}
                  placeholder="https://"
                  spellCheck={false}
                  onChange={(event) => updateShortcut(index, { url: event.target.value })}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove shortcut"
                  onClick={() => setShortcuts((items) => items.filter((_, itemIndex) => itemIndex !== index))}
                >
                  <CloseIcon />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="flex gap-2">
              <button
                type="button"
                className="choice"
                disabled={shortcuts.length >= 8}
                onClick={() => setShortcuts((items) => [...items, { label: '', url: 'https://' }])}
              >
                Add
              </button>
              <button type="button" className="choice" disabled={!dirtyShortcuts} onClick={() => void saveShortcuts()}>
                Save shortcuts
              </button>
            </div>
            {shortcutNote && (
              <p className="text-xs text-[var(--muted)]" role="status">
                {shortcutNote}
              </p>
            )}
          </div>
        </section>
        <section>
          <p className="kicker">Tracker blocklist</p>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {BUILTIN_DOMAIN_COUNT} built-in rules are always on. Add more domains, one per line. Subdomains are
            included.
          </p>
          <textarea
            className="block-list mt-3 text-sm"
            value={blockText}
            spellCheck={false}
            placeholder={'ads.example.com\ntracker.example.net'}
            onChange={(event) => onBlockText(event.target.value)}
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <button type="button" className="choice" disabled={!dirtyBlocks || saving} onClick={onSaveBlocklist}>
              {saving ? 'Saving' : 'Save domains'}
            </button>
            {blockNote && (
              <p className="text-xs text-[var(--muted)]" role="status">
                {blockNote}
              </p>
            )}
          </div>
        </section>
        <p className="text-xs text-[var(--muted)]">
          Ember {version} by Tsukuyo. Copyright (c) 2026 Cesar Cabrera. Theme, bookmarks, shortcuts, and extra domains stay on this device. Fire does not erase them. Cesar Cabrera is not liable for how Ember is used, including use that breaks YouTube's terms.
        </p>
      </div>
    </aside>
  )
}

function Toggle({ on, label, detail, onClick }: { on: boolean; label: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="setting-toggle w-full" data-on={on} onClick={onClick}>
      <span className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold">{label}</span>
        <span className="toggle-track" aria-hidden="true" />
      </span>
      <span className="mt-1 block text-xs text-[var(--muted)]">{detail}</span>
    </button>
  )
}
