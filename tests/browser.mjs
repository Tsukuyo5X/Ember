import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const profile = mkdtempSync(join(tmpdir(), 'ember-smoke-'))
const saved = join(profile, 'session.json')
const hits = []
const server = createServer((req, res) => {
  if (/^\/page\d+$/.test(req.url)) hits.push(req.url)
  res.setHeader('Content-Type', 'text/html')
  res.end('<title>Test ' + req.url + '</title><p>Local page</p>')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const exe = process.argv[2]
const errors = []
async function run(test) {
  const instance = await _electron.launch({
    ...(exe ? { executablePath: resolve(exe) } : {}),
    args: ['--user-data-dir=' + profile, ...(!exe ? ['.'] : [])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', APPDATA: profile },
    timeout: 15000,
  })
  try {
    const page = await waitUntil(() => instance.windows().find(win => win.url().startsWith('file:')), 'Ember window')
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => errors.push(error.stack))
    assert.equal(await instance.evaluate(({app}) => app.getPath('userData')), profile)
    await page.locator('[aria-label="Search tabs"]').waitFor()
    await test(page, instance)
  } finally {
    await instance.close()
  }
}
const getState = page => page.evaluate(() => window.ember.getState())
async function waitUntil(check, description) {
  const deadline = Date.now() + 10000
  do {
    const value = await check()
    if (value) return value
    await delay(25)
  } while (Date.now() < deadline)
  throw Error('Timed out waiting for ' + description + '. Requests: ' + hits.join(', ') + '. Errors: ' + errors.join(', '))
}
const ready = (page, suffix) => waitUntil(async () => {
  const state = await getState(page)
  const tab = state.tabs.find(t => t.id === state.activeTabId)
  return tab.url === origin + suffix && tab.title === 'Test ' + suffix && !tab.loading && !tab.sleeping
}, suffix)

async function dragTab(page, from, to, cancel = false) {
  const tabs = page.getByRole('tab')
  const a = await tabs.nth(from).boundingBox()
  const b = await tabs.nth(to).boundingBox()
  const y = a.y + a.height / 2
  await page.mouse.move(a.x + a.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, y, { steps: 10 })
  await page.locator('.tab[data-dragging]').waitFor()
  if (cancel) await page.keyboard.press('Escape')
  await page.mouse.up()
  await page.locator('.tab[data-dragging]').waitFor({ state: 'detached' })
}

async function checkReorder(page, state) {
  const ids = state.tabs.map(t => t.id)
  const order = async () => (await getState(page)).tabs.map(t => t.id)
  const expectAt = async (id, index) => {
    await waitUntil(async () => (await order())[index] === id, 'tab to move')
    await page.waitForFunction(({id, index}) =>
      document.querySelectorAll('[role=tab]')[index]?.dataset.tabId === id, {id, index})
  }
  await dragTab(page, 1, 3)
  await expectAt(ids[1], 3)
  assert.equal((await getState(page)).activeTabId, state.activeTabId)
  assert.equal((await getState(page)).tabs[3].sleeping, true)
  await dragTab(page, 3, 1, true)
  assert.equal((await order())[3], ids[1])
  await dragTab(page, 3, 0)
  await expectAt(ids[1], 1)
  assert.deepEqual(await order(), ids)
  await page.evaluate(([a, b]) => window.ember.moveTab(a, b), ids)
  assert.deepEqual(await order(), ids)
  await page.getByRole('tab').nth(3).press('Control+Shift+ArrowLeft')
  await expectAt(ids[3], 2)
  await dragTab(page, 2, 3)
  await expectAt(ids[3], 3)
  assert.deepEqual(await order(), ids)
  assert.deepEqual(hits, ['/page3'])
  console.log('Drag, cancel, pinned boundary, keyboard reorder and sleeping tabs passed')
}

async function checkCrowdedStrip(page, instance) {
  await instance.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(800, 650))
  await page.waitForFunction(() => window.innerWidth <= 800)
  const strip = page.getByRole('tablist')
  const tabs = page.getByRole('tab')
  await strip.evaluate(el => { el.scrollLeft = 0 })
  const {tabs: before, activeTabId} = await getState(page)
  const box = await strip.boundingBox()
  const first = await tabs.first().boundingBox()
  const y = first.y + first.height / 2
  await page.mouse.move(first.x + first.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 6, y, { steps: 8 })
  await page.waitForFunction(() => {
    const el = document.querySelector('.tabs')
    const last = Array.from(el.querySelectorAll('.tab')).at(-1)
    return el.scrollLeft > 0 && last.offsetLeft + last.offsetWidth - el.offsetLeft <= el.scrollLeft + el.clientWidth + 1
  })
  await page.mouse.up()
  await waitUntil(async () => (await getState(page)).tabs.at(-1).id === before[0].id, 'edge scroll drop')
  assert.equal((await getState(page)).activeTabId, activeTabId)
  await page.evaluate(async () => {
    const api = window.ember
    const { tabs } = await api.getState()
    await api.pinTab(tabs[0].id)
    await api.pinTab(tabs[1].id)
  })
  await page.waitForFunction(() => document.querySelectorAll('.tab[data-pinned=true]').length === 2)
  await strip.evaluate(el => { el.scrollLeft = 0 })
  await dragTab(page, 0, 1)
  await waitUntil(async () => (await getState(page)).tabs[0].id === before[2].id, 'pinned tab reorder')
  console.log('Edge scrolling and pinned tab reordering passed')
}

async function checkMusic() {
  const dir = join(profile, 'music')
  mkdirSync(dir, { recursive: true })
  const tracks = Array.from({ length: 602 }, (_, i) => ({
    id: (i + 1).toString(16).padStart(20, '0'), title: 'Test song ' + i, artist: 'Test artist',
    duration: 100, path: join(dir, i + '.wav'),
  }))
  const [a, b] = tracks.map(t => t.id)
  const seed = (name, data) => writeFileSync(join(dir, name + '.json'), JSON.stringify(data))
  seed('library', tracks)
  seed('collections', { playlists: [{id:'0123456789abcdef', name:'Duplicates', ids:[a, b, a]}], favorites: [a, b], plays: { [a]: 4, bad: -1 } })
  seed('player', { queue: [a, ...tracks.map(t => t.id)], index: 0, normalize: false })
  await run(async page => {
    // Test the player's event handling without reading files or producing audio.
    await page.addInitScript(() => {
      window.Audio = class extends EventTarget {
        paused = true
        currentTime = 0
        duration = 100
        load() {}
        removeAttribute() {}
        pause() { this.paused = true; this.dispatchEvent(new Event('pause')) }
        async play() {
          this.paused = false
          window.testDeck = this
          this.dispatchEvent(new Event('play'))
          this.dispatchEvent(new Event('playing'))
        }
      }
    })
    await page.reload()
    const click = name => page.getByRole('button', {name, exact:true}).first().click({timeout:3000})
    const nav = name => page.locator('.music-nav').getByRole('button', {name, exact:true}).click({timeout:3000})
    await click('Equalizer')
    await page.getByText('Bass boost', {exact:true}).click()
    await page.getByLabel('EQ profile name').fill('Desk')
    await click('Save profile')
    await click('Reset')
    await page.getByLabel('Load EQ profile').selectOption('Desk')
    assert.equal(await page.getByLabel('31Hz gain').inputValue(), '6')
    await click('Equalizer, on')
    await click('Music')
    await nav('Queue')
    await page.getByText('1–100 of 602').waitFor({timeout:2500})
    await page.getByText('Next', {exact:true}).click()
    await page.getByText('101–200 of 602').waitFor()
    await page.getByLabel('Search queue').fill('Test song 601')
    await click('Remove Test song 601 from the queue')
    await page.getByText('No matching songs.').waitFor()
    await page.getByLabel('Search queue').fill('')
    await click('Shuffle')
    await page.getByText('1–100 of 601').waitFor()
    await nav('Listening stats')
    await page.getByText('4 plays', {exact:true}).waitFor()
    await page.getByText('Unplayed favorites', {exact:true}).click()
    await page.getByText('1 play', {exact:true}).waitFor()
    await page.evaluate(() => {
      window.testDeck.dispatchEvent(new Event('playing'))
      window.testDeck.currentTime = 2
      window.testDeck.dispatchEvent(new Event('timeupdate'))
    })
    await click('Pause history')
    await page.getByText('Most played', {exact:true}).click()
    await page.getByText('Resume history').waitFor()
    await nav('Playlists')
    await click('Play Duplicates')
    await nav('Queue')
    await page.locator('.queue-row').nth(2).waitFor({timeout:2000})
    assert.equal(await page.locator('.queue-row').getByText('Test song 0', {exact:true}).count(), 2)
    await waitUntil(async () => (await page.evaluate(() => window.ember.music.init())).collections.privateListening, 'pause history')
  })
  const stored = JSON.parse(readFileSync(join(dir, 'collections.json')))
  assert.deepEqual(stored.plays, { [a]:4, [b]:1 })
  assert.equal(stored.profiles[0].name, 'Desk')
  assert.equal(stored.privateListening, true)
  seed('player', {})
  await run(async page => {
    const click = name => page.getByRole('button', {name, exact:true}).first().click({timeout:3000})
    await page.locator('button[aria-label^="Equalizer"]').click()
    await page.getByLabel('Load EQ profile').selectOption('Desk')
    await click('Delete profile')
    await click('Confirm deletion')
    await click('Equalizer, on')
    await click('Music')
    await click('Listening stats')
    await click('Resume history')
    await click('Clear history')
    await click('Clear plays and recently played')
    await page.getByText(/0 plays ·/).waitFor()
  })
  const reset = JSON.parse(readFileSync(join(dir, 'collections.json')))
  assert.deepEqual(reset.plays, {})
  assert.deepEqual(reset.recent, [])
  assert.equal(reset.profiles.length, 0)
  assert.equal(reset.privateListening, false)
  assert.deepEqual(reset.favorites, [a,b])
  console.log('EQ profile, long queue, shuffle, stats, smart playlists and private listening passed')
}

// Ask Windows which areas initiate a native title-bar drag without moving the pointer.
async function checkTabStrip(page, instance) {
  const points = await page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect()
    const strip = rect('.tabs')
    const add = rect('.tab-add')
    const tab = rect('.tab')
    const search = rect('[aria-label="Search tabs"]')
    const center = r => r.left + r.width / 2
    return {
      xs: [center(tab), center(add), (add.right + strip.right) / 2, strip.right + 20, center(search)],
      y: tab.top + tab.height / 2,
      scale: devicePixelRatio,
      gap: search.left - strip.right,
    }
  })
  assert.ok(points.gap >= 40)
  if (process.platform !== 'win32') return
  const handle = await instance.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readBigUInt64LE().toString())
  const xs = points.xs.map(x => Math.round(x * points.scale)).join(',')
  const y = Math.round(points.y * points.scale)
  const script = `
    Add-Type -Name Native -Namespace Ember -MemberDefinition '
      [System.Runtime.InteropServices.DllImport("user32.dll")]
      public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
      [System.Runtime.InteropServices.DllImport("user32.dll")]
      public static extern bool ClientToScreen(IntPtr h, ref long pt);'
    $window = [IntPtr]${handle}
    foreach ($x in @(${xs})) {
      [long]$pt = ([long]${y} -shl 32) + $x
      if (![Ember.Native]::ClientToScreen($window, [ref]$pt)) { throw 'Invalid window' }
      $pos = (($pt -shr 16) -band 0xffff0000L) -bor ($pt -band 65535)
      [Ember.Native]::SendMessage($window, 0x84, [IntPtr]::Zero, [IntPtr]$pos).ToInt32()
    }`
  const hits = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {encoding:'utf8', windowsHide:true})
  // HTCLIENT = 1, HTCAPTION = 2
  assert.deepEqual(hits.trim().split(/\s+/).map(Number), [1, 1, 2, 2, 1])
  console.log('Windows detected both drag regions and clickable tab controls')
}

try {
  writeFileSync(join(profile, 'prefs.json'), JSON.stringify({restoreSession:true}))
  writeFileSync(saved, JSON.stringify({ tabs: Array.from({length:12}, (_, i) =>
    ({url: origin + '/page' + i, title:'Page ' + i, active:i === 3, pinned:i === 0, muted:i === 2})) }))
  await run(async (page, instance) => {
    await ready(page, '/page3')
    assert.deepEqual(hits, ['/page3'])
    const state = await getState(page)
    assert.equal(state.tabs.filter(tab => tab.sleeping).length, 11)
    assert.equal(state.tabs[2].muted, true)
    assert.equal(state.tabs[0].pinned, true)
    await page.evaluate(async () => {
      const api = window.ember
      const s = await api.getState()
      await api.sleepTab(s.activeTabId)
    })
    assert.equal((await getState(page)).tabs[3].sleeping, false)
    assert.equal(await instance.evaluate(({webContents}) => webContents.getAllWebContents().filter(w => w.getURL().includes('/page')).length), 1)
    console.log('Restored 12 tabs with one loaded page')
    const shortcut = (keyCode, shift = false) => instance.evaluate(({ BrowserWindow }, { keyCode, shift }) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents
      const modifiers = shift ? ['control', 'shift'] : ['control']
      contents.focus()
      contents.sendInputEvent({ type:'keyDown', keyCode, modifiers })
      contents.sendInputEvent({ type:'keyUp', keyCode, modifiers })
    }, {keyCode, shift})
    await page.waitForFunction(() => document.querySelectorAll('[role=tab]').length === 12)
    await checkReorder(page, state)
    await shortcut('A', true)
    const search = page.getByRole('textbox', {name:'Search open tabs'})
    await search.fill('Page 2')
    await search.press('Enter')
    await ready(page, '/page2')
    assert.deepEqual(hits, ['/page3', '/page2'])
    await page.locator('[aria-label="Search tabs"]').click()
    await page.getByText('Sleep', {exact:true}).click()
    await page.getByText('Sleep tab', {exact:true}).click()
    await waitUntil(async () => (await getState(page)).tabs[3].sleeping, 'tab to sleep')
    await page.keyboard.press('Escape')
    await shortcut('4')
    await ready(page, '/page3')
    assert.equal(hits.filter(url => url === '/page3').length, 2)
    console.log('Search, keyboard switching, sleep and wake passed')
    await page.evaluate(async () => {
      const api = window.ember
      const tab = (await api.getState()).tabs[2]
      await api.pinTab(tab.id)
      await api.sleepTab(tab.id)
      const pinned = (await api.getState()).tabs.find(t => t.id === tab.id)
      if (!pinned.pinned || pinned.sleeping) throw Error('Pinned tab was not protected')
      await api.pinTab(tab.id)
    })
    await shortcut('9')
    await ready(page, '/page11')
    await page.evaluate(() => window.ember.navigate('ember://newtab'))
    await page.locator('[aria-label="Search or enter an address"]').waitFor()
    await page.locator('[aria-label="Back"]').click()
    await ready(page, '/page11')
    await shortcut('2')
    await ready(page, '/page2')
    await dragTab(page, 1, 3)
    await waitUntil(async () => (await getState(page)).tabs[3].muted, 'muted tab at index 3')
    const cleared = await page.evaluate(() => window.ember.fire('15m'))
    assert.ok(cleared.ok && cleared.historyRemoved > 0)
    assert.equal((await getState(page)).historyCount, 0)
    console.log('Active and pinned tab protection and timed Fire passed')
  })
  assert.equal(JSON.parse(readFileSync(saved)).tabs.find(t => t.active).url, origin + '/page2')
  await run(async (page, instance) => {
    await ready(page, '/page2')
    assert.equal((await getState(page)).tabs[3].muted, true)
    await page.locator('[aria-label="Settings"]').click()
    await page.getByText('Restore tabs', {exact:true}).click()
    await page.waitForFunction(() => !window.ember.getPrefsSync().restoreSession)
    assert.equal(existsSync(saved), false)
    console.log('Session selection and removal passed')
    const before = hits.length
    await page.evaluate(async () => {
      const api = window.ember
      const state = await api.getState()
      await api.closeTab(state.tabs[0].id)
      await api.fire('all')
      await api.reopenTab()
    })
    const state = await getState(page)
    assert.equal(state.tabs.length, 11)
    assert.equal(state.historyCount, 0)
    assert.equal(hits.length, before)
    console.log('Fire cleared history and recently closed tabs without reloading')
    await page.keyboard.press('Escape')
    await checkCrowdedStrip(page, instance)
  })
  assert.equal(existsSync(saved), false)
  await run(async (page, instance) => {
    await checkTabStrip(page, instance)
    const state = await getState(page)
    assert.equal(state.tabs.length, 1)
    assert.equal(state.tabs[0].isNewTab, true)
    await page.locator('[aria-label="Music"]').click()
    await page.locator('.music-page').waitFor()
    await page.locator('[aria-label="Settings"]').click()
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
    await page.getByText(`Ember ${version} by Tsukuyo`).waitFor({state:'attached'})
  })
  await checkMusic()
  assert.deepEqual(errors, [])
  console.log('Clean restart, Music and Settings passed')
} finally {
  server.close()
  rmSync(profile, {recursive:true, force:true, maxRetries:5})
}
