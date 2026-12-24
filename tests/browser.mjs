import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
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
    const cleared = await page.evaluate(() => window.ember.fire('15m'))
    assert.ok(cleared.ok && cleared.historyRemoved > 0)
    assert.equal((await getState(page)).historyCount, 0)
    console.log('Active and pinned tab protection and timed Fire passed')
  })
  assert.equal(JSON.parse(readFileSync(saved)).tabs.find(t => t.active).url, origin + '/page2')
  await run(async page => {
    await ready(page, '/page2')
    assert.equal((await getState(page)).tabs[1].muted, true)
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
  assert.deepEqual(errors, [])
  console.log('Clean restart, Music and Settings passed')
} finally {
  server.close()
  rmSync(profile, {recursive:true, force:true, maxRetries:5})
}
