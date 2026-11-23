// 流畅性探针（version 无关：同一份脚本对 旧版 v1 / 新版 v2 各跑一次，产出可对比的 JSON）
//
// 用法：
//   GARDEN_BASE=http://127.0.0.1:3211 node scripts/acceptance/perf-probe.mjs v1
//   GARDEN_BASE=http://127.0.0.1:3211 node scripts/acceptance/perf-probe.mjs v2
//   输出：.workbuddy/backups/perf/<label>-<时间戳>.json + 控制台表格
//
// 口径（全部在本机 prod 产物 node scripts/start-prod.mjs 上跑，CPU 4× 节流，避免 dev 模式虚高）：
//   cold.*      首屏：TTFB / FCP / LCP / DCL / load（ms）
//   nav.toDetail    列表点开第一篇 → 正文标题可见（ms）
//   nav.backToList  详情页返回 → 列表行重新可见（ms），并记录返回后 scrollTop（旧版应为 0 = 丢失）
//   scroll.*    列表页连续滚动 2.4s：帧数 / 平均帧耗时 / p95 帧耗时 / >50ms 长任务数
//   input.*     列表搜索框连打 8 字符：每次 keydown→下一帧的耗时均值与 p95
//   weight.*    /notes 首屏 JS / CSS 传输字节（gzip 后实测）
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BASE, ROOT_KEY, CHROME, PROJECT_ROOT, loadPuppeteer } from './_env.mjs'

const puppeteer = await loadPuppeteer()
const LABEL = process.argv[2] || 'unlabeled'
if (!ROOT_KEY) {
  console.error('[perf] 缺少登录密钥：请创建 .env.acceptance 或设置 GARDEN_ROOT_KEY')
  process.exit(1)
}
const OUT = resolve(PROJECT_ROOT, '.workbuddy/backups/perf')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-device-scale-factor=1'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const errors = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))

// CPU 4× 节流：本机太快会掩盖真实差异，节流后帧耗时与长任务才可比
const cdp = await page.target().createCDPSession()
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })

// ---------- 登录 ----------
await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 90000 })
await page.type('input[type="password"]', ROOT_KEY)
await page.evaluate(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('进入花园'))?.click())
await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 60000 })
await page.waitForFunction(() => !!document.querySelector('[data-create-menu]'), { timeout: 60000 })
await page.evaluate(() => localStorage.setItem('theme', 'light'))
// 版本轴按参数写进 localStorage：不写的话两次跑的都是旧版，数字必然一模一样。
await page.evaluate((v) => { try { localStorage.setItem('garden-app-version', v) } catch { /* ignore */ } }, LABEL)
await sleep(500)

// ---------- 1) 首屏 ----------
await page.goto(BASE + '/notes', { waitUntil: 'networkidle2', timeout: 90000 })
await sleep(800)
const cold = await page.evaluate(() => {
  const nav = performance.getEntriesByType('navigation')[0] || {}
  const paints = performance.getEntriesByType('paint')
  const fcp = paints.find((p) => p.name === 'first-contentful-paint')?.startTime ?? null
  const lcp = window.__lcp ?? null
  const nodes = document.querySelectorAll('*').length
  const res = performance.getEntriesByType('resource')
  const sum = (re) => res.filter((r) => re.test(r.name)).reduce((a, r) => a + (r.encodedBodySize || r.transferSize || 0), 0)
  return {
    ttfb: Math.round(nav.responseStart ?? 0),
    fcp: fcp == null ? null : Math.round(fcp),
    lcp: lcp == null ? null : Math.round(lcp),
    dcl: Math.round(nav.domContentLoadedEventEnd ?? 0),
    load: Math.round(nav.loadEventEnd ?? 0),
    domNodes: nodes,
    jsBytes: sum(/\/_nuxt\/.*\.js/),
    cssBytes: sum(/\/_nuxt\/.*\.css/)
  }
}).catch(() => null)

// LCP 需要提前挂 observer，重载一次取准值
await page.evaluate(() => {
  window.__lcp = null
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__lcp = e.startTime
  }).observe({ type: 'largest-contentful-paint', buffered: true })
})
await page.reload({ waitUntil: 'networkidle2' })
await sleep(800)
const lcpValue = await page.evaluate(() => window.__lcp)

// 说明：路由跳转一律在 page 层驱动（mark → page.click → waitForFunction → 读 mark），
// 不在单个 evaluate 里跨导航，否则执行上下文被销毁。mark 读不到 = 发生了整页重载。
// 旧版列表行是 <a href=/notes/...>，新版是 [data-v2-row]（button + router.push），
// 所以行选择器要同时认这两种，否则同一个脚本只能在旧版上跑。
const ROW = 'main a[href^="/notes/"], [data-v2-row]'
// 必须等正文真的渲染出来（ArticleReader 的 <article>）：
// 只等 pathname + h1 会在 SPA 里于 URL 变化的瞬间就为真，量出 50ms 这种假数字。
const DETAIL_READY = () => location.pathname.startsWith('/notes/') && !!document.querySelector('main article')
const LIST_READY = () => !location.pathname.startsWith('/notes/') && !!document.querySelector('main a[href^="/notes/"], [data-v2-row]')

async function readMark() {
  return page.evaluate(() => {
    const e = performance.getEntriesByName('t0')[0]
    const nav = performance.getEntriesByType('navigation')[0]
    return {
      ms: e ? Math.round(performance.now() - e.startTime) : null,
      hardReload: !e,
      navType: nav ? nav.type : 'unknown',
    }
  })
}

// ---------- 2) 列表 → 详情 ----------
await page.goto(BASE + '/notes', { waitUntil: 'networkidle2' })
await sleep(600)
// 像人一样先"看着这一行"再点：V2 在 hover 时预热路由分包与正文，V1 没有这一步。
// 悬停等待不计入耗时（mark 在 hover 之后），这样两版比的是"从按下到看到正文"。
const hoverTarget = (await page.$('[data-v2-row] button:nth-of-type(2)')) ?? (await page.$(ROW))
if (hoverTarget) { await hoverTarget.hover().catch(() => {}); await sleep(320) }
await page.evaluate(() => performance.mark('t0'))
// V2 的行是 <li data-v2-row>，点行心会命中外层 div 而非内部 button（不导航），
// 所以先试行内第二个 button（第 1 个是勾选框），再退回整行点击。
const clickFirstRow = async () => {
  const inner = await page.$('[data-v2-row] button:nth-of-type(2)')
  if (inner) return inner.click()
  const row = await page.$(ROW)
  if (row) return row.click()
  return null
}
await clickFirstRow()
let nav1Ready = await page
  .waitForFunction(DETAIL_READY, { timeout: 15000 })
  .then(() => true)
  .catch(() => false)
if (!nav1Ready) {
  // 兜底：拿第一篇的 slug 直接进（两套骨架通用）
  const slug = await page.evaluate(async () => {
    const r = await fetch('/api/notes?pageSize=1').then((x) => x.json()).catch(() => null)
    return r?.notes?.[0]?.slug || null
  })
  if (slug) {
    await page.goto(BASE + '/notes/' + slug.split('/').map(encodeURIComponent).join('/'), { waitUntil: 'networkidle2' })
    nav1Ready = await page.waitForFunction(DETAIL_READY, { timeout: 15000 }).then(() => true).catch(() => false)
  }
}
await page.evaluate(() => { const h1 = document.querySelector('main h1'); if (h1) h1.getBoundingClientRect() })
const nav1 = { ok: nav1Ready, ...(await readMark()) }

// ---------- 3) 详情 → 列表（返回） ----------
await page.evaluate(() => performance.mark('t0'))
await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {})
const nav2Ready = await page
  .waitForFunction(LIST_READY, { timeout: 15000 })
  .then(() => true)
  .catch(() => false)
const nav2 = { ok: nav2Ready, rows: await page.$$eval(ROW, (els) => els.length).catch(() => 0), ...(await readMark()) }

// 单独测一次「滚动后返回」：v1 预期 scrollTop 归零
await page.goto(BASE + '/notes', { waitUntil: 'networkidle2' })
await sleep(600)
// 用手势滚（真实 wheel），不用 main.scrollTop=480：
// V2 的位置记忆是手势门控的（程序化滚动不该被记账），程序化赋值会导致测不出恢复能力。
await page.mouse.move(640, 480)
for (let i = 0; i < 6; i++) { await page.mouse.wheel({ deltaY: 120 }); await sleep(60) }
await sleep(300)
const before = await page.evaluate(() => Math.round(document.querySelector('main[data-scroll-root]')?.scrollTop ?? -1))
await page.evaluate(() => performance.mark('t0'))
await clickFirstRow()
await page.waitForFunction(DETAIL_READY, { timeout: 15000 }).catch(() => {})
await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {})
await page.waitForFunction(LIST_READY, { timeout: 15000 }).catch(() => {})
// 恢复是渐进的（等列表挂载 + 高度就绪），最多等 2.5s 取稳定值，
// 只等 2 帧会测成 0，误判"新版也丢滚动"。
let after = 0
for (let i = 0; i < 25; i++) {
  await sleep(100)
  after = await page.evaluate(() => Math.round(document.querySelector('main[data-scroll-root]')?.scrollTop ?? -1))
  if (after > 0) break
}
const backScroll = { before, after, ...(await readMark()) }

// ---------- 4) 列表滚动帧率 ----------
await page.goto(BASE + '/notes', { waitUntil: 'networkidle2' })
await sleep(600)
const scroll = await page.evaluate(async () => {
  const main = document.querySelector('main[data-scroll-root]')
  if (!main) return null
  const longTasks = []
  const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push(Math.round(e.duration)) })
  try { po.observe({ type: 'longtask', buffered: false }) } catch { /* 不支持则跳过 */ }
  const frames = []
  let last = performance.now()
  const t0 = last
  main.scrollTop = 0
  await new Promise((done) => {
    const step = () => {
      const now = performance.now()
      frames.push(now - last)
      last = now
      main.scrollTop += 24
      if (now - t0 < 2400) requestAnimationFrame(step)
      else done()
    }
    requestAnimationFrame(step)
  })
  po.disconnect()
  const sorted = [...frames].sort((a, b) => a - b)
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0
  const avg = frames.reduce((a, b) => a + b, 0) / (frames.length || 1)
  return {
    frames: frames.length,
    fps: Math.round((frames.length / ((performance.now() - t0) / 1000)) * 10) / 10,
    avgFrameMs: Math.round(avg * 100) / 100,
    p95FrameMs: Math.round(p95 * 100) / 100,
    longTasks: longTasks.length,
    longTaskMaxMs: longTasks.length ? Math.max(...longTasks) : 0
  }
})

// ---------- 5) 输入延迟 ----------
const input = await page.evaluate(async () => {
  const el = document.querySelector('main input[type="text"], main input:not([type])')
  if (!el) return null
  el.focus()
  const deltas = []
  for (const ch of 'rustlang') {
    const t0 = performance.now()
    el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }))
    el.value += ch
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => requestAnimationFrame(r))
    deltas.push(performance.now() - t0)
  }
  const sorted = [...deltas].sort((a, b) => a - b)
  return {
    samples: deltas.length,
    avgMs: Math.round((deltas.reduce((a, b) => a + b, 0) / deltas.length) * 100) / 100,
    p95Ms: Math.round((sorted[Math.floor(sorted.length * 0.95)] ?? 0) * 100) / 100
  }
})

const report = {
  label: LABEL,
  base: BASE,
  at: new Date().toISOString(),
  cold: cold ? { ...cold, lcp: lcpValue == null ? cold.lcp : Math.round(lcpValue) } : null,
  navToDetail: nav1,
  navBackToList: nav2,
  backScroll,
  scroll,
  input,
  pageErrors: errors
}

const file = resolve(OUT, `${LABEL}-${Date.now()}.json`)
writeFileSync(file, JSON.stringify(report, null, 2), 'utf-8')

const pad = (v, w = 10) => String(v).padStart(w)
console.log(`\n=== perf: ${LABEL} @ ${report.at} ===`)
if (report.cold) {
  console.log(`cold      TTFB ${pad(report.cold.ttfb)}ms  FCP ${pad(report.cold.fcp)}ms  LCP ${pad(report.cold.lcp)}ms  DCL ${pad(report.cold.dcl)}ms  load ${pad(report.cold.load)}ms`)
  console.log(`weight    JS ${pad(Math.round(report.cold.jsBytes / 1024))}KB  CSS ${pad(Math.round(report.cold.cssBytes / 1024))}KB  DOM ${pad(report.cold.domNodes)} nodes`)
}
if (report.navToDetail?.ok) console.log(`nav       list→detail ${pad(report.navToDetail.ms)}ms`)
if (report.backScroll) console.log(`nav       detail→list ${pad(report.backScroll.ms)}ms  scrollTop ${report.backScroll.before} → ${report.backScroll.after}`)
if (report.scroll) console.log(`scroll    fps ${pad(report.scroll.fps)}  avg ${pad(report.scroll.avgFrameMs)}ms  p95 ${pad(report.scroll.p95FrameMs)}ms  longtask ${report.scroll.longTasks} (max ${report.scroll.longTaskMaxMs}ms)`)
if (report.input) console.log(`input     avg ${pad(report.input.avgMs)}ms  p95 ${pad(report.input.p95Ms)}ms`)
if (errors.length) console.log(`errors    ${errors.length}: ${errors[0]}`)
console.log(`report    ${file}\n`)

await browser.close()
