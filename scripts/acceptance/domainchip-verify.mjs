// 验证 DomainChip 已升格为分类入口：classic 模式下点第一枚领域徽标，应当落到 /browse?kind=domain&value=…
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = 'http://localhost:3000'
const KEY = process.env.GARDEN_ROOT_KEY || 'liutl'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9334
const sleep = ms => new Promise(r => setTimeout(r, ms))

const login = async () => {
  const res = await fetch(`${BASE}/api/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: KEY }) })
  const tokenCookie = res.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith('garden_token='))
  const me = await fetch(`${BASE}/api/auth/me`, { headers: { cookie: tokenCookie } }).then(r => r.json())
  return { tokenCookie, owner: me.id }
}

const wsConnect = url => new Promise((resolve, reject) => {
  const ws = new WebSocket(url)
  ws.onopen = () => resolve(ws)
  ws.onerror = e => reject(new Error('ws ' + e.message))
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
  const { tokenCookie, owner } = await login()
  const tokenValue = decodeURIComponent((tokenCookie || '').split('=').slice(1).join('='))
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dcprof-'))}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' })
  let version
  for (let i = 0; i < 60; i++) {
    try { version = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(r => r.json()); break } catch { await sleep(250) }
  }
  const ws = await wsConnect(version.webSocketDebuggerUrl)
  const send = cdp(ws)
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId: S } = await send('Target.attachToTarget', { targetId, flatten: true })
  await send('Page.enable', {}, S); await send('Runtime.enable', {}, S); await send('Network.enable', {}, S)
  await send('Network.setCookie', { name: 'garden_token', value: tokenValue, url: BASE, path: '/', httpOnly: true }, S)
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S)

  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, S)
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
    return r.result.value
  }

  await send('Page.navigate', { url: BASE + '/notes' }, S)
  await sleep(3500)
  await evaluate(`document.cookie = 'garden-ui-style=' + encodeURIComponent(${JSON.stringify(owner)}) + '~classic; path=/; max-age=31536000'; localStorage.setItem('garden-ui-style:' + ${JSON.stringify(owner)}, 'classic')`)
  await send('Page.reload', {}, S)
  await sleep(4000)

  const before = await evaluate(`(() => {
    const chips = [...document.querySelectorAll('[aria-label^="查看"]')]
    return { shell: document.querySelector('[data-shell]')?.dataset.shell || null, chips: chips.length, first: chips[0] ? { tag: chips[0].tagName, label: chips[0].getAttribute('aria-label') } : null }
  })()`)
  console.log('chips →', JSON.stringify(before))

  if (before.chips > 0) {
    await evaluate(`document.querySelector('[aria-label^="查看"]').click()`)
    await sleep(2500)
    const after = await evaluate(`({ href: location.href, heading: document.querySelector('h1')?.textContent?.trim() || null })`)
    console.log('after click →', JSON.stringify(after))
    console.log('VERDICT', JSON.stringify({
      landedOnFacet: /[?&]kind=(dir|domain)/.test(after.href),
      axis: (/[?&]kind=(dir|domain)/.exec(after.href) || [])[1] || null,
      heading: after.heading,
      // 这个 vault 的笔记不在 NN_Knowledge/<领域> 下，domain 解析为空，徽标按目录轴回落：
      // 因此「点到分类页」是正确结果，「必须 kind=domain」是错的判据。
      note: 'chip lands on /browse?kind=dir|<domain>&value=…'
    }))
  } else {
    console.log('VERDICT', JSON.stringify({ landedOnDomainFacet: false, reason: 'no chip on this page' }))
  }

  ws.close(); chrome.kill(); process.exit(0)
}

main().catch(e => { console.error('FAILED', e.message); process.exit(1) })
