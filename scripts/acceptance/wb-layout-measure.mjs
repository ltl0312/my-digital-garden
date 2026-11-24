// 量工作台右栏的横向几何：正文列在右栏里到底居不居中、右侧空多少。
// 用 CDP 驱动 headless Chrome，登录后把风格钉到 v2-workbench，再在多个视口读 getBoundingClientRect。
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = 'http://localhost:3000'
const KEY = process.env.GARDEN_ROOT_KEY || 'liutl'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9336
const SLUG = process.env.MEASURE_SLUG || 'notes/ltl/03-数据库/MongoDB/MongoDB-聚合管道'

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
  const owner = me?.id || 'anon'

  const profile = mkdtempSync(join(tmpdir(), 'wbmeasure-'))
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
  const viewport = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, S)

  await viewport(1280, 800)
  await send('Page.navigate', { url: BASE + '/notes' }, S)
  await sleep(3500)
  await evaluate(`(() => {
    const owner = ${JSON.stringify(owner)}
    document.cookie = 'garden-ui-style=' + encodeURIComponent(owner) + '~v2-workbench; path=/; max-age=31536000'
    localStorage.setItem('garden-ui-style:' + owner, 'v2-workbench')
    localStorage.setItem('garden-wb-tree', 'open')
    return true
  })()`)

  const probe = async label => {
    const out = await evaluate(`(() => {
      const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width), right: Math.round(b.right) } }
      const pane = document.querySelector('main.wb-right')
      const note = document.querySelector('[data-wb-note]')
      const body = document.querySelector('.wb-note-body')
      const surface = document.querySelector('.note-surface')
      const para = surface?.querySelector('p, table, ul')
      const cs = el => el ? getComputedStyle(el) : null
      return {
        dpr: window.devicePixelRatio,
        innerWidth: window.innerWidth,
        shell: document.querySelector('[data-shell]')?.getAttribute('data-shell') || null,
        title: document.title,
        hasNote: !!note,
        pane: r(pane), note: r(note), body: r(body), surface: r(surface), firstBlock: r(para),
        bodyStyle: cs(body) ? { maxWidth: cs(body).maxWidth, ml: cs(body).marginLeft, mr: cs(body).marginRight } : null,
        surfaceStyle: cs(surface) ? { maxWidth: cs(surface).maxWidth, ml: cs(surface).marginLeft, mr: cs(surface).marginRight } : null,
        gapLeft: pane && para ? Math.round(para.getBoundingClientRect().left - pane.getBoundingClientRect().left) : null,
        gapRight: pane && para ? Math.round(pane.getBoundingClientRect().right - para.getBoundingClientRect().right) : null,
        rail: r(document.querySelector('[data-toc-rail]')),
        railDisplay: document.querySelector('.wb-note-rail') ? getComputedStyle(document.querySelector('.wb-note-rail')).display : null,
        railItems: document.querySelectorAll('[data-toc-rail] a, [data-toc-rail] li').length
      }
    })()`)
    console.log(label, JSON.stringify(out))
    return out
  }

  for (const [w, h] of [[2560, 1320], [1920, 1080], [1280, 800]]) {
    await viewport(w, h)
    await send('Page.navigate', { url: `${BASE}/${encodeURI(SLUG)}` }, S)
    await sleep(4000)
    await probe(`${w}x${h} →`)
    if (process.env.SHOT) {
      const shot = await send('Page.captureScreenshot', { format: 'png' }, S)
      writeFileSync(`.tmp-wb-layout-${w}.png`, Buffer.from(shot.data, 'base64'))
      console.log('shot →', `.tmp-wb-layout-${w}.png`)
    }
  }

  ws.close()
  chrome.kill()
  process.exit(0)
}

main().catch(e => { console.error('FAILED', e.message); process.exit(1) })
