// 8 套新主题 × 亮/暗 = 16 张真实页面截图 + 令牌/玻璃断言。
//
// 与 docs/design/preview/shots 的区别：那边是"设计稿"（独立 HTML，手写槽位），
// 这边是**跑在真应用里的首页**——组件、骨架、真实数据（289 笔记 / 1395 双链）全在。
// 设计稿对得上、真页面不对，才是换肤没接上；所以两套图都要在。
//
// 用法（需要先有一个在跑的实例）：
//   pnpm dev --port 3100            # 或 pnpm build && cd .output/server && PORT=3100 node index.mjs
//   GARDEN_BASE=http://127.0.0.1:3100 node scripts/acceptance/skin-16-shots.mjs
// 输出：.workbuddy/backups/skin-16/<id>-<mode>.png + report.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BASE, ROOT_KEY, CHROME, PROJECT_ROOT, loadPuppeteer } from './_env.mjs'

const OUT = resolve(PROJECT_ROOT, '.workbuddy/backups/skin-16')
mkdirSync(OUT, { recursive: true })

const spec = JSON.parse(readFileSync(resolve(PROJECT_ROOT, 'docs/design/theme-modes.v2.json'), 'utf-8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const rows = []
const record = (ok, id, detail) => {
  rows.push({ ok, id, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${detail}`)
}

if (!ROOT_KEY) {
  console.error('[skin16] 缺少登录密钥：请在 .env.acceptance 里设置 GARDEN_ROOT_KEY')
  process.exit(1)
}

const puppeteer = await loadPuppeteer()
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })

const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)))

// ---------- 登录 ----------
await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2', timeout: 120000 })
await page.type('input[type="password"]', ROOT_KEY)
await page.evaluate(() => {
  Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('进入花园'))?.click()
})
await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 120000 })
await page.waitForFunction(() => !!document.querySelector('[data-create-menu]'), { timeout: 120000 })

const setStore = (skin, theme) =>
  page.evaluate(({ s, t }) => {
    localStorage.setItem('garden-skin', s)
    localStorage.setItem('theme', t)
  }, { s: skin, t: theme })

const computed = (name) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name)

// 玻璃断言取"正文里的卡片"，不是浮层：浮层被规则显式还原成不透明底，
// 拿它测 blur 永远读到 0（这条曾经把 "plain 无毛玻璃" 的断言做成了假绿）。
const cardBlur = () =>
  page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.rounded-card'))
    const body = cards.find((el) => {
      const cs = getComputedStyle(el)
      if (cs.position === 'fixed' || cs.position === 'absolute') return false
      const r = el.getBoundingClientRect()
      return r.width > 120 && r.height > 40
    })
    if (!body) return null
    const cs = getComputedStyle(body)
    const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none'
    const m = /blur\(([\d.]+)px\)/.exec(bf)
    return { blur: m ? Number(m[1]) : 0, filter: bf, bg: cs.backgroundColor }
  })

const normalizeHex = (v) => {
  const s = String(v || '').trim().toUpperCase()
  if (/^#[0-9A-F]{6}$/.test(s)) return s
  const m = /^#([0-9A-F])([0-9A-F])([0-9A-F])$/.exec(s)
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : s
}

// ---------- 16 变体 ----------
for (const theme of spec.themes) {
  for (const mode of ['light', 'dark']) {
    const variant = theme.modes?.[mode]
    if (!variant) {
      record(false, `${theme.id}-${mode}`, '规格里没有这一态')
      continue
    }
    await setStore(theme.id, mode)
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle2', timeout: 120000 })
    await page.waitForFunction(() => !!document.querySelector('[data-create-menu]'), { timeout: 120000 })
    await sleep(900) // 让环境层的径向渐变/noise 与字体就位，别截到半张

    const attr = await page.evaluate(() => document.documentElement.getAttribute('data-skin'))
    const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    record(attr === theme.id, `${theme.id}-${mode} · data-skin`, `attr=${attr}`)
    record(dark === (mode === 'dark'), `${theme.id}-${mode} · .dark`, `class=${dark}`)

    const canvas = await computed('--canvas')
    const wantCanvas = normalizeHex(variant.tokens?.['--canvas'])
    record(normalizeHex(canvas) === wantCanvas, `${theme.id}-${mode} · --canvas`,
      `实际 ${canvas} / 期望 ${variant.tokens?.['--canvas']}`)

    const accent = await computed('--accent')
    record(normalizeHex(accent) === normalizeHex(variant.tokens?.['--accent']),
      `${theme.id}-${mode} · --accent`, `实际 ${accent} / 期望 ${variant.tokens?.['--accent']}`)

    const glass = await cardBlur()
    const wantBlur = Number(variant.card?.blur ?? 0)
    // 只断言"该有玻璃的地方确实有"，阈值放宽到 ±2px：浏览器按 DPR 取整，不会正好等于设计值
    record(glass != null && Math.abs(glass.blur - wantBlur) <= 2, `${theme.id}-${mode} · 卡片 blur`,
      `实际 ${glass ? glass.blur : 'n/a'}px / 期望 ${wantBlur}px  (${glass ? glass.filter : ''})`)

    // 标题可见性回归：渐变标题靠 text-fill-color:transparent + background-image 组合显形，
    // 一旦规格缺 --h1-grad（流彩亮色曾经如此），字会被整段抹掉 —— 能选中、看不见。
    const head = await page.evaluate(() => {
      const el = document.querySelector('main h1, h1')
      if (!el) return null
      const cs = getComputedStyle(el)
      return {
        text: (el.textContent || '').trim().slice(0, 8),
        fill: cs.webkitTextFillColor || cs.color,
        bgImage: cs.backgroundImage || 'none'
      }
    })
    const fillGone = !head || /rgba\(0, 0, 0, 0\)|^transparent$/.test(head.fill.trim())
    record(!fillGone || head.bgImage !== 'none', `${theme.id}-${mode} · 标题可见`,
      head ? `"${head.text}" fill=${head.fill} bg=${head.bgImage === 'none' ? 'none' : 'gradient'}` : '未找到 h1')

    const file = resolve(OUT, `${theme.id}-${mode}.png`)
    await page.screenshot({ path: file, type: 'png' })
    console.log(`  ↳ ${file}`)
  }
}

// ---------- 切换器：10 项、分组、弹层可达 ----------
await setStore('frost', 'light')
await page.goto(`${BASE}/`, { waitUntil: 'networkidle2', timeout: 120000 })
await page.waitForFunction(() => !!document.querySelector('[data-create-menu]'), { timeout: 120000 })
await sleep(500)
await page.evaluate(() => document.querySelector('.skin-toggle button')?.click())
await sleep(350)
const radios = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.skin-toggle [role="radio"]')).map((el) => ({
    label: el.textContent?.trim().replace(/\s+/g, ' '),
    checked: el.getAttribute('aria-checked'),
  })))
record(radios.length === 10, '切换器 · 10 个选项', `实际 ${radios.length}`)
record(radios.some((r) => r.checked === 'true'), '切换器 · 当前项 aria-checked=true',
  radios.filter((r) => r.checked === 'true').map((r) => r.label).join(',') || '无')
await page.screenshot({ path: resolve(OUT, '_toggle-open.png'), type: 'png' })

// ---------- 收尾 ----------
record(pageErrors.length === 0, '页面无未捕获异常', pageErrors.slice(0, 2).join(' | ') || '0 条')
await browser.close()

const fails = rows.filter((r) => !r.ok)
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify({
  base: BASE,
  at: new Date().toISOString(),
  total: rows.length,
  fails: fails.length,
  rows,
}, null, 2), 'utf-8')
console.log(`\n${rows.length - fails.length}/${rows.length} passed · 报告 ${resolve(OUT, 'report.json')}`)
process.exit(fails.length === 0 ? 0 : 1)
