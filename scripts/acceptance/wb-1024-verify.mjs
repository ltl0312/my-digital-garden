// 1024×768 视口下验证「工作台三栏默认收树」的实机脚本。
// 用 CDP（Chrome DevTools Protocol）驱动一个独立的 headless Chrome：
// 登录拿 cookie → 把风格钉到 v2-workbench → 用 Emulation 把视口设成 1024×768 → 读 DOM。
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = 'http://localhost:3000'
const KEY = process.env.GARDEN_ROOT_KEY || 'liutl'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9333

const sleep = ms => new Promise(r => setTimeout(r, ms))

const login = async () => {
  const res = await fetch(`${BASE}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: KEY })
  })
  if (!res.ok) throw new Error(`login failed ${res.status}`)
  const tokenCookie = res.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith('garden_token='))
  const me = await fetch(`${BASE}/api/auth/me`, { headers: { cookie: tokenCookie } }).then(r => r.json()).catch(() => ({}))
  return { tokenCookie, me }
}

const wsConnect = url => new Promise((resolve, reject) => {
  const ws = new WebSocket(url)
  ws.onopen = () => resolve(ws)
  ws.onerror = e => reject(new Error('ws error ' + e.message))
})

const cdp = ws => {
  let id = 0
  const pending = new Map()
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
    }
  }
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const msgId = ++id
    pending.set(msgId, { resolve, reject })
    ws.send(JSON.stringify({ id: msgId, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
}

const main = async () => {
  const { tokenCookie, me } = await login()
  const tokenValue = decodeURIComponent((tokenCookie || '').split('=').slice(1).join('='))
  const owner = me?.id || me?.keyId || me?.label || 'anon'
  console.log('owner =', owner, '| me =', JSON.stringify(me).slice(0, 200))

  const profile = mkdtempSync(join(tmpdir(), 'wbprof-'))
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'
  ], { stdio: 'ignore' })

  let version
  for (let i = 0; i < 60; i++) {
    try { version = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(r => r.json()); break } catch { await sleep(250) }
  }
  if (!version) throw new Error('chrome did not expose CDP')

  const ws = await wsConnect(version.webSocketDebuggerUrl)
  const send = cdp(ws)
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const S = sessionId
  await send('Page.enable', {}, S)
  await send('Runtime.enable', {}, S)
  await send('Network.enable', {}, S)
  await send('Network.setCookie', { name: 'garden_token', value: tokenValue, url: BASE, path: '/', httpOnly: true }, S)

  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, S)
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''))
    return r.result.value
  }

  const viewport = async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, S)
  }

  // 1) 先按 1280 载入一次，把风格钉到工作台（写 cookie + localStorage，等价于点账户菜单里的 C）
  await viewport(1280, 800)
  await send('Page.navigate', { url: BASE + '/' }, S)
  await sleep(3500)
  await evaluate(`(() => {
    const owner = ${JSON.stringify(owner)}
    document.cookie = 'garden-ui-style=' + encodeURIComponent(owner) + '~v2-workbench; path=/; max-age=31536000'
    localStorage.setItem('garden-ui-style:' + owner, 'v2-workbench')
    localStorage.removeItem('garden-wb-tree')
    localStorage.removeItem('garden-wb-density')
    localStorage.removeItem('garden-note-density')
    return document.cookie
  })()`)

  const probe = async label => {
    const out = await evaluate(`(() => {
      const tree = document.querySelector('.wb-tree')
      const shell = document.querySelector('[data-shell]')?.getAttribute('data-shell') || null
      const root = document.querySelector('[data-workbench-root]')
      const mid = document.querySelector('.wb-mid')
      return {
        shell,
        density: root?.getAttribute('data-density') ?? null,
        innerWidth: window.innerWidth,
        treeOpen: tree ? tree.classList.contains('is-open') : null,
        treeWidth: tree ? Math.round(tree.getBoundingClientRect().width) : null,
        treeVisibility: tree ? getComputedStyle(tree).visibility : null,
        midWidth: mid ? Math.round(mid.getBoundingClientRect().width) : null,
        rightWidth: (() => { const r = document.querySelector('.wb-right'); return r ? Math.round(r.getBoundingClientRect().width) : null })(),
        bodyClass: document.querySelector('.wb-body')?.className ?? null
      }
    })()`)
    console.log(label, JSON.stringify(out))
    return out
  }

  // 2) 1024×768 首屏（无存档）—— 预期 treeOpen=false，中栏可见，右栏 ≈ 1024-316
  await viewport(1024, 768)
  await send('Page.reload', {}, S)
  await sleep(4000)
  const at1024 = await probe('1024 首屏 →')

  // 3) 同一视口下按 ⌘B/按钮展开，再刷新 —— 预期记住「开」
  await evaluate(`document.querySelector('.wb-tree-toggle')?.click()`)
  await sleep(600)
  const opened = await probe('1024 展开后 →')
  await send('Page.reload', {}, S)
  await sleep(3500)
  const reopened = await probe('1024 刷新后（应记住展开）→')

  // 4) 1280×800 首屏（无存档）—— 预期 treeOpen=true
  await evaluate(`localStorage.removeItem('garden-wb-tree')`)
  await viewport(1280, 800)
  await send('Page.reload', {}, S)
  await sleep(3500)
  const at1280 = await probe('1280 首屏 →')

  console.log('\nVERDICT', JSON.stringify({
    at1024Collapsed: at1024.treeOpen === false,
    midVisibleAt1024: at1024.midWidth > 0,
    persistedOpen: reopened.treeOpen === true && opened.treeOpen === true,
    at1280Expanded: at1280.treeOpen === true
  }))

  ws.close()
  chrome.kill()
  process.exit(0)
}

main().catch(e => { console.error('FAILED', e.message); process.exit(1) })
