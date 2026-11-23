// 皮肤（skin）验收：新旧主题切换的稳定性 + 首帧不闪 + 脏值容错 + 减少动效 + 旧皮肤零回归锚点
//
// 用法：
//   GARDEN_BASE=http://127.0.0.1:3210 node scripts/acceptance/skin-verify.mjs
//   截图输出：.workbuddy/backups/skin-shots/
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { BASE, ROOT_KEY, CHROME, PROJECT_ROOT, loadPuppeteer } from './_env.mjs'

const puppeteer = await loadPuppeteer()
if (!ROOT_KEY) {
  console.error('[skin] 缺少登录密钥：请创建 .env.acceptance 或设置 GARDEN_ROOT_KEY')
  process.exit(1)
}

const OUT = resolve(PROJECT_ROOT, '.workbuddy/backups/skin-shots')
mkdirSync(OUT, { recursive: true })

const results = []
const log = (id, ok, extra = '') => {
  results.push({ id, ok, extra })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${extra ? ' | ' + extra : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const page = await browser.newPage()
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 240)))
await page.setViewport({ width: 1440, height: 900 })

const setSkinStorage = (v) =>
  page.evaluate((val) => {
    if (val === null) localStorage.removeItem('garden-skin')
    else localStorage.setItem('garden-skin', val)
  }, v)

const skinAttr = () => page.evaluate(() => document.documentElement.getAttribute('data-skin'))
const token = (name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name)

// ---------- 登录 ----------
await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 90000 })
await page.type('input[type="password"]', ROOT_KEY)
await page.evaluate(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('进入花园'))?.click())
await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 60000 })
await page.waitForFunction(() => !!document.querySelector('[data-create-menu]'), { timeout: 60000 })
await sleep(600)

// 明暗必须在每次断言前显式钉住，否则会跟随系统 prefers-color-scheme，读到的是暗色令牌
const setThemeStorage = (v) => page.evaluate((val) => localStorage.setItem('theme', val), v)
await setThemeStorage('light')

// ---------- 1. 首帧不闪：内联脚本必须在 DOMContentLoaded 之前就写好 data-skin ----------
await setSkinStorage('aurora')
await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 })
const firstPaintSkin = await skinAttr()
log('US-2 首帧皮肤 = aurora（内联脚本上色，非挂载后补）', firstPaintSkin === 'aurora', String(firstPaintSkin))
await page.waitForFunction(() => !!document.querySelector('[data-create-menu]'), { timeout: 60000 })
await sleep(400)

// ---------- 2. 皮肤令牌确实生效（aurora vs dawn） ----------
const auroraCanvas = await token('--canvas')
log('aurora 亮色 --canvas = #F1F4FA', auroraCanvas.toUpperCase() === '#F1F4FA', auroraCanvas)
const auroraRadius = await token('--r-16')
log('aurora --r-16 放大到 18px', auroraRadius === '18px', auroraRadius)

await setSkinStorage('dawn')
await page.reload({ waitUntil: 'networkidle2' })
await sleep(600)
const dawnCanvas = await token('--canvas')
log('旧皮肤 dawn 亮色 --canvas 保持原值 #F5F4EF', dawnCanvas.toUpperCase() === '#F5F4EF', dawnCanvas)
const dawnRadius = await token('--r-16')
log('旧皮肤 dawn --r-16 保持原值 16px', dawnRadius === '16px', dawnRadius)
const dawnAccent = await token('--accent')
log('旧皮肤 dawn --accent 保持 #0E7C5A', dawnAccent.toUpperCase() === '#0E7C5A', dawnAccent)

// ---------- 2b. aurora 暗色必须压过 .dark（特异性 0,2,1 vs 0,1,0） ----------
await setSkinStorage('aurora')
await setThemeStorage('dark')
await page.reload({ waitUntil: 'networkidle2' })
await sleep(600)
const auroraDarkCanvas = await token('--canvas')
log('aurora 暗色 --canvas = #070A12（压过 DAWN 暗色 #0A0D13）', auroraDarkCanvas.toUpperCase() === '#070A12', auroraDarkCanvas)
const auroraDarkAccent = await token('--accent')
log('aurora 暗色 --accent = #8B9CFF', auroraDarkAccent.toUpperCase() === '#8B9CFF', auroraDarkAccent)
const auroraDarkScheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
log('aurora 暗色 color-scheme = dark（select 不黑块）', String(auroraDarkScheme).includes('dark'), String(auroraDarkScheme))
await setThemeStorage('light')
await setSkinStorage('dawn')
await page.reload({ waitUntil: 'networkidle2' })
await sleep(500)

// ---------- 3. 入口存在且可读屏（US-6） ----------
const railLabel = await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.app-rail button, nav button')).find((el) =>
    (el.getAttribute('aria-label') || '').includes('界面主题'))
  return b ? b.getAttribute('aria-label') : null
})
log('图标栏皮肤按钮有 aria-label', !!railLabel, String(railLabel))
const toggleExists = await page.evaluate(() => !!document.querySelector('[role="radiogroup"][aria-label="界面主题（皮肤）"]'))
log('顶栏皮肤分段切换器已渲染', toggleExists)

// ---------- 4. 切换连续性（US-1）：路由 / 滚动 / 侧栏宽度 / DOM 节点 / 编辑态 ----------
await page.goto(BASE + '/notes', { waitUntil: 'networkidle2', timeout: 90000 })
await sleep(900)
await page.evaluate(() => {
  const main = document.querySelector('main[data-scroll-root]')
  if (main) main.scrollTop = 420
  // 哨兵：切换若重挂载了 AppShell / 页面，这个属性会消失
  document.querySelector('main[data-scroll-root]')?.setAttribute('data-skin-sentinel', '1')
  window.__skinSwitchMarker = 'kept'
})
await sleep(200)
const before = await page.evaluate(() => ({
  path: location.pathname + location.search,
  scrollTop: document.querySelector('main[data-scroll-root]')?.scrollTop ?? -1,
  sidebarW: getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w').trim(),
  historyLen: history.length,
  marker: window.__skinSwitchMarker,
}))
// 点顶栏「流光」
await page.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('[role="radiogroup"][aria-label="界面主题（皮肤）"] button'))
    .find((b) => b.textContent.trim() === '流光')
  btn?.click()
})
await sleep(1200)
const after = await page.evaluate(() => ({
  path: location.pathname + location.search,
  scrollTop: document.querySelector('main[data-scroll-root]')?.scrollTop ?? -1,
  sidebarW: getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w').trim(),
  historyLen: history.length,
  marker: window.__skinSwitchMarker,
  sentinel: document.querySelector('main[data-scroll-root]')?.getAttribute('data-skin-sentinel'),
  skin: document.documentElement.getAttribute('data-skin'),
  stored: localStorage.getItem('garden-skin'),
}))
log('切换后 data-skin = aurora', after.skin === 'aurora', String(after.skin))
log('切换后 localStorage garden-skin = aurora', after.stored === 'aurora', String(after.stored))
log('切换后路由未变', before.path === after.path, `${before.path} → ${after.path}`)
log('切换后滚动位置保持', before.scrollTop === after.scrollTop, `${before.scrollTop} → ${after.scrollTop}`)
log('切换后侧栏宽度不变', before.sidebarW === after.sidebarW, `${before.sidebarW} → ${after.sidebarW}`)
log('切换后 history.length 不变', before.historyLen === after.historyLen)
log('NuxtPage/AppShell 未重挂载（哨兵属性仍在）', after.sentinel === '1' && after.marker === 'kept')

// 切回旧皮肤：必须能回到 100% 原始的 dawn 值
await page.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('[role="radiogroup"][aria-label="界面主题（皮肤）"] button'))
    .find((b) => b.textContent.trim() === '经典')
  btn?.click()
})
await sleep(1200)
const backCanvas = await token('--canvas')
log('切回 dawn 后 --canvas 回到 #F5F4EF', backCanvas.toUpperCase() === '#F5F4EF', backCanvas)

// ---------- 5. 脏值容错（US-4） ----------
for (const dirty of ['AURORA', '{"skin":"aurora"}', '', 'null', 'sql']) {
  await setSkinStorage(dirty)
  await page.reload({ waitUntil: 'networkidle2' })
  await sleep(500)
  const attr = await skinAttr()
  log(`脏值 ${JSON.stringify(dirty)} 静默回落 dawn`, attr === 'dawn', String(attr))
}

// ---------- 6. 减少动效（US-5） ----------
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
await page.reload({ waitUntil: 'networkidle2' })
await sleep(500)
await page.evaluate(() => document.querySelector('.app-rail button[aria-pressed]')?.parentElement?.querySelector('button')?.click())
await sleep(500)
const maxDur = await page.evaluate(() => {
  const els = Array.from(document.querySelectorAll('header, nav, main, button, a, div')).slice(0, 120)
  let worst = 0
  for (const el of els) {
    const d = parseFloat(getComputedStyle(el).transitionDuration) || 0
    if (d > worst) worst = d
  }
  return worst
})
log('reduce 下无 0.2s 强制过渡（最长过渡 ≤ 0.02s）', maxDur <= 0.02, `${maxDur}s`)
const switchingLeft = await page.evaluate(() => document.documentElement.classList.contains('theme-switching'))
log('reduce 切换后 theme-switching 未残留', switchingLeft === false)
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])

// ---------- 7. 四态截图 ----------
const shots = []
for (const vp of [{ w: 1440, h: 900, tag: 'desktop' }, { w: 390, h: 844, tag: 'mobile' }]) {
  await page.setViewport({ width: vp.w, height: vp.h })
  for (const skin of ['dawn', 'aurora']) {
    for (const theme of ['light', 'dark']) {
      await setSkinStorage(skin)
      await page.evaluate((t) => localStorage.setItem('theme', t), theme)
      await page.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 60000 })
      await sleep(900)
      const file = resolve(OUT, `${skin}-${theme}-${vp.tag}.png`)
      await page.screenshot({ path: file })
      shots.push(file)
    }
  }
}
log('四态截图已生成', shots.length === 8, `${shots.length} 张`)
// 恢复默认（不把验收的偏好留给用户）
await setSkinStorage('dawn')
await page.evaluate(() => localStorage.setItem('theme', 'light'))

log('页面无 JS 运行时错误', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n[skin] ${results.length - failed.length}/${results.length} PASS；截图：${OUT}`)
process.exit(failed.length ? 1 : 0)
