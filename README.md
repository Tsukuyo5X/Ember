# Ember

Ember is a Windows desktop browser by Tsukuyo. It includes a searchable tab panel, tracker blocking, customizable themes and a browser-wide equalizer.

## Install on Windows x64

Download **one** installer from the [latest GitHub release](https://github.com/Tsukuyo5X/Ember/releases/latest). Choose the EXE for a guided setup or the MSI for a machine-wide installation. Close Ember before upgrading and use the same installer type as before.

The installers are unsigned, so Windows may show a publisher warning. To check a download, run `Get-FileHash .\Ember-Setup-0.5.0.exe -Algorithm SHA256` in PowerShell from your downloads folder, substituting the filename you downloaded. Compare the result with the matching line in the release's `SHA256SUMS.txt`.

## Customize new tabs

Open a new tab and select **Customize**. Choose a color theme, adjust the tab shape and text size, or pick **Solid color** to use less memory. The **Ember Lake** illustration is a static image bundled with the browser.

Select **Add shortcut** to pin up to eight sites. Edit or remove them in **Customize → New tab shortcuts**. Open **History** or **Bookmarks** on demand from the top right of a new tab.

## Manage tabs

Drag a tab left or right to rearrange it. Hold it near an edge to scroll, or press Escape to cancel. Pinned tabs move within their own group. Reordering keeps the current page selected and leaves sleeping pages unloaded.

Drag the empty space in the tab strip to move the window. A gap beside the tab count stays available even when tabs overflow.

Click the tab count or press **Ctrl+Shift+A**. Search by title, address, or a status such as `pinned`, `playing`, `muted` or `sleeping`. Use the arrow keys and Enter to open a result.

**Sleep** unloads an inactive page to free memory. Save your work first. Waking the tab reloads its URL and discards unsaved changes and its back/forward history. You can't manually put a tab to sleep while it is active, pinned, loading or playing audio.

| Shortcut | Action |
| --- | --- |
| Ctrl+Shift+Left / Right | Move the focused tab one position |
| Ctrl+1 through Ctrl+8 | Select a tab by position |
| Ctrl+9 | Select the last tab |
| Ctrl+T / Ctrl+W | Open / close a tab |
| Ctrl+Shift+T | Reopen a closed tab |
| Ctrl+L | Focus the address bar |
| Ctrl+F | Find on the page |
| Ctrl+D | Toggle a bookmark |
| Ctrl+H | Open the library |

## Browser equalizer

Select **Equalizer** on the toolbar. Choose a preset or adjust the preamp and ten bands. Save up to 32 named profiles for headphones or speakers. Profiles from earlier versions are imported when you first open the panel.

While enabled, Ember routes audible tabs through a shared local audio graph. This includes audio from embedded frames and Web Audio. Muting or closing a tab stops its route. Turning off the equalizer restores normal browser output. Audio is processed in memory without recording, microphone access or system-wide audio capture. Very short sounds can finish before a route starts. Some protected content or audio sent to a separate output device may be unavailable for processing.

The built-in music player has been removed. Existing user files are left in place.

## Privacy controls

- **Restore tabs** is off by default. When enabled, Ember saves web addresses, titles, pins, mute settings and the selected web tab locally. Only the selected page loads at startup. Turning restore off removes the saved tab list. Browsing history is separate.
- **Fire** clears history and recently closed tabs for the chosen period and clears the entire cache. Timed clearing uses recorded visits and cookie changes, so it can remove older site data for sites visited during the period. Open tabs remain open, can save new data and may still appear in a restored session.
- **Shield** filters known domains. Some ads and trackers can still get through. Online searches and third-party services receive the requests you send to them.

## Development and tests

The Windows x64 release was built with Node.js 26 and npm. For authorized development, run these commands in the project root.

```powershell
npm ci
node node_modules/electron/install.js
npm test
```

The test suite checks TypeScript, builds Ember and opens the app with a temporary profile and local test pages. Use `npm run dev` for development. Use `npm run dist` to build both installers, then `node tests/browser.mjs release/win-unpacked/Ember.exe` to check the packaged app.

## License

Ember is licensed for personal, non-commercial use. See the [license](LICENSE) for source viewing, use and distribution terms.
