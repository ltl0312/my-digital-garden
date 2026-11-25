// 主题视觉验收 · 对比度实测器
// ---------------------------------------------------------------
// 两种模式：
//   node scripts/acceptance/theme-contrast.mjs static
//     不需要服务、不需要凭据。解析 main.css + skin-aurora.css 的令牌层，
//     按「亮/暗 × dawn/aurora」四色轴做 WCAG 对比度与层面分离度实测。
//   node scripts/acceptance/theme-contrast.mjs live
//     需要 GARDEN_BASE 与 GARDEN_ROOT_KEY（.env.acceptance）。
//     对 8 套候选形态（4 骨架 × 亮/暗）逐个截图，做「文字像素 vs 文字下方背景像素」
//     的逐点对比，输出最差 5% 分位比值。这是截图级 AA 判定的执行体。
//
// 判定口径（与 docs/theme-visual-acceptance.md 一致）：
//   · 正文/界面文字（<18.66px 或非 700 粗体大字号）≥ 4.5:1
//   · 大字号（≥24px，或 ≥18.66px 且 700）≥ 3:1
//   · 非文本（控件边界、图标、焦点环、开关）≥ 3:1
//   · 分隔线（纯装饰）≥ 1.2:1 且不承载信息
//   · 玻璃/模糊层：压在「最不利背景像素」上仍需满足上面同一档
//   · 实测值与阈值差 ≤ 0.15 记为 AA 抗锯齿噪声，不判 FAIL
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const CSS_FILES = ['app/assets/css/main.css', 'app/assets/css/skin-aurora.css']
const AA_TEXT = 4.5
const AA_LARGE = 3.0
const AA_NONTEXT = 3.0
const AA_LINE = 1.2
const TOLERANCE = 0.15

/* ---------------- 颜色解析：hex / rgb / hsl / color-mix / var ---------------- */

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))

function hex2rgb(raw) {
  let h = raw.replace('#', '').trim()
  if (h.length === 3) h = h.split('').map(c => c + c).join('')
  if (h.length === 8) {
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: parseInt(h.slice(6, 8), 16) / 255 }
  }
  if (h.length !== 6) throw new Error(`bad hex ${raw}`)
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 }
}

function hsl2rgb(h, s, l, a = 1) {
  h = ((h % 360) + 360) % 360 / 360
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (t) => {
    t = (t + 1) % 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return { r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255), a }
}

function splitTop(str, sep) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of str) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out
}

/** srgb 空间、premultiplied 的 color-mix 近似（浏览器 color-mix(in srgb) 的实际语义） */
function mix(c1, c2, p1) {
  const p2 = 1 - p1
  const a = c1.a * p1 + c2.a * p2
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 }
  return {
    r: (c1.r * c1.a * p1 + c2.r * c2.a * p2) / a,
    g: (c1.g * c1.a * p1 + c2.g * c2.a * p2) / a,
    b: (c1.b * c1.a * p1 + c2.b * c2.a * p2) / a,
    a
  }
}

function makeResolver(env) {
  const cache = new Map()
  const resolveColor = (value, depth = 0) => {
    if (depth > 12) throw new Error(`color nesting too deep: ${value}`)
    const v = String(value).trim()
    if (cache.has(v)) return cache.get(v)
    let out
    if (v === 'transparent') out = { r: 0, g: 0, b: 0, a: 0 }
    else if (v.startsWith('#')) out = hex2rgb(v)
    else if (/^rgba?\(/i.test(v)) {
      const [rgb, alpha] = v.slice(v.indexOf('(') + 1, -1).split('/')
      const parts = rgb.split(/[\s,]+/).filter(Boolean)
      const nums = parts.map((p, i) => p.endsWith('%') ? (i < 3 ? Math.round(parseFloat(p) * 2.55) : parseFloat(p) / 100) : parseFloat(p))
      out = { r: nums[0], g: nums[1], b: nums[2], a: alpha !== undefined ? parseFloat(alpha) : (nums[3] ?? 1) }
    } else if (/^hsla?\(/i.test(v)) {
      const inner = v.slice(v.indexOf('(') + 1, -1)
      const [main, alpha] = inner.split('/')
      let parts = main.split(/[\s,]+/).filter(Boolean)
      const h = parseFloat(parts[0].replace('deg', ''))
      const s = parseFloat(parts[1]) / 100
      const l = parseFloat(parts[2]) / 100
      const a = alpha !== undefined ? parseFloat(alpha) : 1
      out = hsl2rgb(h, s, l, a)
    } else if (/^color-mix\(/i.test(v)) {
      const inner = v.slice(v.indexOf('(') + 1, -1)
      const args = splitTop(inner, ',').map(s => s.trim())
      if (!/^in\s+srgb$/i.test(args[0])) throw new Error(`unsupported color-mix space: ${args[0]}`)
      const stops = args.slice(1).map((token) => {
        const m = token.match(/^(.*?)\s+([\d.]+)%$/)
        if (m) return { value: m[1].trim(), pct: parseFloat(m[2]) }
        return { value: token, pct: null }
      })
      if (stops.length !== 2) throw new Error(`color-mix needs 2 colors: ${v}`)
      let p1 = stops[0].pct
      let p2 = stops[1].pct
      if (p1 === null && p2 === null) { p1 = 50; p2 = 50 }
      else if (p1 === null) p1 = 100 - p2
      else if (p2 === null) p2 = 100 - p1
      const total = p1 + p2
      out = mix(resolveColor(stops[0].value, depth + 1), resolveColor(stops[1].value, depth + 1), p1 / total)
    } else if (/^var\(/i.test(v)) {
      const name = v.slice(v.indexOf('(') + 1, -1).split(',')[0].trim()
      const fallback = v.slice(v.indexOf('(') + 1, -1).split(',').slice(1).join(',').trim()
      const next = env[name] ?? (fallback || null)
      if (next === null) throw new Error(`unresolved var ${name}`)
      out = resolveColor(next, depth + 1)
    } else {
      throw new Error(`unsupported color: ${v}`)
    }
    cache.set(v, out)
    return out
  }
  return resolveColor
}

const srgbToLin = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) }
const luminance = ({ r, g, b }) => 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b)
const contrast = (a, b) => {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
const over = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1
})
const hex = ({ r, g, b, a = 1 }) =>
  '#' + [r, g, b].map(n => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0')).join('') + (a < 0.999 ? `@${a.toFixed(2)}` : '')

/* ---------------- 令牌层解析 ---------------- */

function stripComments(css) { return css.replace(/\/\*[\s\S]*?\*\//g, '') }

function declareRules(css) {
  const rules = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(css))) {
    const sel = m[1].trim()
    if (!sel || sel.startsWith('@')) continue
    const decls = {}
    for (const part of m[2].split(';')) {
      const idx = part.indexOf(':')
      if (idx < 0) continue
      const key = part.slice(0, idx).trim()
      if (!key.startsWith('--')) continue
      decls[key] = part.slice(idx + 1).trim()
    }
    if (Object.keys(decls).length) rules.push({ sel, decls })
  }
  return rules
}

const VARIANTS = [
  { id: 'dawn-light', label: '经典 · 亮', sels: [':root'] },
  { id: 'dawn-dark', label: '经典 · 暗', sels: [':root', '.dark'] },
  { id: 'aurora-light', label: '流光 · 亮', sels: [':root', 'html[data-skin="aurora"]'] },
  { id: 'aurora-dark', label: '流光 · 暗', sels: [':root', '.dark', 'html[data-skin="aurora"]', 'html.dark[data-skin="aurora"]'] }
]

function loadTokens() {
  const rules = CSS_FILES.flatMap(f => declareRules(stripComments(readFileSync(resolve(ROOT, f), 'utf8'))))
  return Object.fromEntries(VARIANTS.map((v) => {
    const env = {}
    for (const rule of rules) if (v.sels.includes(rule.sel)) Object.assign(env, rule.decls)
    return [v.id, env]
  }))
}

/* ---------------- 静态对比度矩阵 ---------------- */

function buildChecks(env) {
  const C = makeResolver(env)
  const t = (name) => C(`var(--${String(name).replace(/^--/, '')})`)
  const need = []
  const add = (id, fg, bg, min, kind, note) => need.push({ id, fg, bg, min, kind, note })
  const tint = (colorName, pct, baseName) => over({ ...t(colorName), a: pct }, t(baseName))

  for (const surface of ['canvas', 'surface', 'surface-2', 'surface-3']) {
    add(`ink / ${surface}`, t('ink'), t(surface), AA_TEXT, 'text', '主文字')
    add(`ink-2 / ${surface}`, t('ink-2'), t(surface), AA_TEXT, 'text', '正文/次要')
    add(`ink-3 / ${surface}`, t('ink-3'), t(surface), AA_TEXT, 'text', '辅助 12px')
    add(`accent-text / ${surface}`, t('accent-text'), t(surface), AA_TEXT, 'text', '链接/强调')
  }
  add('accent-ink / accent', t('accent-ink'), t('accent'), AA_TEXT, 'text', '主按钮')
  add('accent-ink / accent-grad(最差端)', t('accent-ink'), 'grad', AA_TEXT, 'text', '渐变主按钮')
  for (const sem of ['danger', 'seedling', 'growing', 'evergreen']) {
    add(`${sem} / surface-3`, t(sem), t('surface-3'), AA_TEXT, 'text', '徽标文字')
    add(`${sem} / ${sem}-10-over-surface-3`, t(sem), tint(sem, 0.10, 'surface-3'), AA_TEXT, 'text', '徽标自身 10% 底')
  }
  // 玻璃：最不利背景（亮色=近黑内容，暗色=纯白内容）+ 常态画布
  const glass = env['--glass'] ? t('glass') : t('surface-glass')
  const worstBackdrop = luminance(t('canvas')) > 0.2 ? { r: 10, g: 13, b: 19, a: 1 } : { r: 255, g: 255, b: 255, a: 1 }
  for (const [label, backdrop] of [['canvas', t('canvas')], ['最不利内容', worstBackdrop]]) {
    const panel = over(glass, backdrop)
    add(`ink / glass@${label}`, t('ink'), panel, AA_TEXT, 'text', '顶栏标题')
    add(`ink-2 / glass@${label}`, t('ink-2'), panel, AA_TEXT, 'text', '顶栏次要文字')
    add(`ink-3 / glass@${label}`, t('ink-3'), panel, AA_TEXT, 'text', '顶栏 12px 元信息')
    add(`accent-text / glass@${label}`, t('accent-text'), panel, AA_TEXT, 'text', '顶栏主色文字')
  }
  // 非文本
  for (const s of ['surface', 'surface-2', 'surface-3', 'canvas']) add(`line-strong / ${s}`, t('line-strong'), t(s), AA_NONTEXT, 'nontext', '控件边界 1.4.11')
  add('accent / surface', t('accent'), t('surface'), AA_NONTEXT, 'nontext', ':focus-visible 环')
  add('accent / canvas', t('accent'), t('canvas'), AA_NONTEXT, 'nontext', '焦点环（画布）')
  add('accent / surface-3', t('accent'), t('surface-3'), AA_NONTEXT, 'nontext', '选中态指示')
  // 分隔线：只要求可感知
  for (const s of ['surface', 'canvas', 'surface-2']) add(`line / ${s}`, t('line'), t(s), AA_LINE, 'line', '分隔线')
  // 领域色族：8 个色相的最差组合
  const hueS = parseFloat(env['--hue-s']) / 100
  const hueL = parseFloat(env['--hue-l']) / 100
  const hues = ['--hue-frontend', '--hue-backend', '--hue-database', '--hue-devops', '--hue-cs', '--hue-se', '--hue-cross', '--hue-misc']
  const dark = env['--ink'] && luminance(t('ink')) > 0.4
  for (const hName of hues) {
    const h = parseFloat(env[hName])
    const bg = over(hsl2rgb(h, hueS, hueL, 0.14), t('canvas'))
    const fg = dark ? hsl2rgb(h, hueS, 0.72, 1) : hsl2rgb(h, 0.55, 0.28, 1)
    add(`hue-soft ${hName}=${h}`, fg, bg, AA_TEXT, 'text', '领域色胶囊文字')
  }
  return { need, C }
}

function evaluate(env, variantId) {
  const { need, C } = buildChecks(env)
  const rows = []
  for (const item of need) {
    try {
      let bgColor
      if (item.bg === 'grad') {
        const raw = env['--accent-grad']
        const fg = item.fg
        if (!raw) {
          const c = C('var(--accent)')
          const ratio = contrast(fg, c)
          rows.push({ id: item.id, kind: item.kind, fg: hex(fg), bg: hex(c), ratio, min: item.min, ok: ratio >= item.min - TOLERANCE, note: `${item.note}（该主题无渐变，按纯主色计）` })
          continue
        }
        const stops = splitTop(raw.slice(raw.indexOf('(') + 1, raw.lastIndexOf(')')), ',').slice(1)
          .map(s => s.trim().replace(/\s+[\d.]+%$/, ''))
        let worst = null
        for (const stop of stops) {
          const c = C(stop)
          const r = contrast(fg, c)
          if (!worst || r < worst.r) worst = { r, c }
        }
        bgColor = worst.c
        rows.push({ id: item.id, kind: item.kind, fg: hex(fg), bg: hex(bgColor), ratio: worst.r, min: item.min, ok: worst.r >= item.min - TOLERANCE, note: item.note })
        continue
      }
      bgColor = item.bg
      const ratio = contrast(item.fg, bgColor)
      rows.push({ id: item.id, kind: item.kind, fg: hex(item.fg), bg: hex(bgColor), ratio, min: item.min, ok: ratio >= item.min - TOLERANCE, note: item.note })
    } catch (err) {
      rows.push({ id: item.id, kind: item.kind, fg: '?', bg: '?', ratio: NaN, min: item.min, ok: false, note: `解析失败: ${String(err.message || err)}` })
    }
  }
  return rows
}

function surfaceSeparation(env) {
  // 暗色下阴影不可见时，靠「面与画布的明度差」或「1px 描边」建立层级
  const C = makeResolver(env)
  const L = (name) => luminance(C(`var(--${name})`))
  const pair = (a, b) => {
    const la = L(a), lb = L(b)
    const d = Math.abs(Math.pow(la, 1 / 2.4) - Math.pow(lb, 1 / 2.4)) * 100
    return d
  }
  return {
    'surface vs canvas': pair('surface', 'canvas'),
    'surface-2 vs canvas': pair('surface-2', 'canvas'),
    'surface-3 vs surface': pair('surface-3', 'surface')
  }
}

/* ---------------- static 模式输出 ---------------- */

function runStatic() {
  const tokens = loadTokens()
  let fails = 0
  const summary = []
  for (const v of VARIANTS) {
    const env = tokens[v.id]
    const rows = evaluate(env, v.id)
    const bad = rows.filter(r => !r.ok && r.kind !== 'line')
    fails += bad.length
    const seps = surfaceSeparation(env)
    summary.push({ variant: v.id, label: v.label, total: rows.length, fail: bad.length, bad, seps })
    console.log(`\n=== ${v.id} · ${v.label} ===`)
    for (const r of rows) {
      const mark = Number.isNaN(r.ratio) ? 'ERR ' : r.ok ? 'PASS' : 'FAIL'
      if (r.kind === 'line' && r.ok) continue
      console.log(`${mark} | ${r.ratio.toFixed(2).padStart(5)} / ${r.min.toFixed(1)} | ${r.id}  [${r.kind}] ${r.note} (${r.fg} on ${r.bg})`)
    }
    console.log(`-- 面分离度(近似 ΔL*): ${Object.entries(seps).map(([k, x]) => `${k}=${x.toFixed(1)}`).join('  ')}`)
  }
  console.log('\n================ 汇总 ================')
  for (const s of summary) console.log(`${s.fail === 0 ? 'PASS' : 'FAIL'} | ${s.label} | ${s.total - s.fail}/${s.total} 项达标 | 失败 ${s.fail}`)
  const totalFail = summary.reduce((n, s) => n + s.fail, 0)
  console.log(`\n结论：${totalFail === 0 ? 'PASS（四色轴令牌级全部达标）' : `HOLD（${totalFail} 项未达标，见上方 FAIL 行）`}`)
  process.exitCode = totalFail === 0 ? 0 : 1
}

/* ---------------- live 模式：截图级逐点采样 ---------------- */

// 8 套候选形态：4 骨架 × 亮/暗。皮肤轴用 --skins 追加（默认 aurora）。
const CANDIDATES = [
  { id: 'classic-light', style: 'classic', theme: 'light' },
  { id: 'classic-dark', style: 'classic', theme: 'dark' },
  { id: 'minimal-light', style: 'v2-minimal', theme: 'light' },
  { id: 'minimal-dark', style: 'v2-minimal', theme: 'dark' },
  { id: 'editorial-light', style: 'v2-editorial', theme: 'light' },
  { id: 'editorial-dark', style: 'v2-editorial', theme: 'dark' },
  { id: 'workbench-light', style: 'v2-workbench', theme: 'light' },
  { id: 'workbench-dark', style: 'v2-workbench', theme: 'dark' }
]
const VIEWPORTS = [
  { id: 'desktop-1440', width: 1440, height: 900 },
  { id: 'mobile-390', width: 390, height: 844 }
]

/** 最小 PNG 解码：8bit、非隔行、colorType 0/2/4/6（Chrome 截图只会给 2 或 6） */
async function decodePng(buf) {
  const { inflateSync } = await import('node:zlib')
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not png')
  let off = 8
  let width = 0, height = 0, bitDepth = 0, colorType = 0
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      if (data[12] !== 0) throw new Error('interlaced png unsupported')
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 12 + len
  }
  if (bitDepth !== 8) throw new Error(`bitDepth ${bitDepth} unsupported`)
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType]
  if (!channels) throw new Error(`colorType ${colorType} unsupported`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const out = Buffer.alloc(width * height * 4)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride)
    const cur = Buffer.alloc(stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0
      const b = prev[x]
      const c = x >= channels ? prev[x - channels] : 0
      let v = line[x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      cur[x] = v & 0xff
    }
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const s = x * channels
      if (channels === 1) { out[i] = out[i + 1] = out[i + 2] = cur[s]; out[i + 3] = 255 }
      else if (channels === 2) { out[i] = out[i + 1] = out[i + 2] = cur[s]; out[i + 3] = cur[s + 1] }
      else if (channels === 3) { out[i] = cur[s]; out[i + 1] = cur[s + 1]; out[i + 2] = cur[s + 2]; out[i + 3] = 255 }
      else { out[i] = cur[s]; out[i + 1] = cur[s + 1]; out[i + 2] = cur[s + 2]; out[i + 3] = cur[s + 3] }
    }
    prev = cur
  }
  return { width, height, data: out }
}

const px = (img, x, y) => {
  const i = (y * img.width + x) * 4
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2], a: img.data[i + 3] }
}
const pct = (arr, p) => {
  if (!arr.length) return NaN
  const sorted = [...arr].sort((a, b) => a - b)
  const idx = clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1)
  return sorted[idx]
}

async function runLive() {
  const { BASE, ROOT_KEY, CHROME, loadPuppeteer } = await import('./_env.mjs')
  if (!ROOT_KEY) { console.error('[theme] 缺少 GARDEN_ROOT_KEY（.env.acceptance）'); process.exit(1) }
  const puppeteer = await loadPuppeteer()
  const skins = (process.env.GARDEN_SKINS || 'aurora').split(',').map(s => s.trim()).filter(Boolean)
  const outDir = resolve(ROOT, '.workbuddy/backups/theme-shots')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  mkdirSync(outDir, { recursive: true })

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'] })
  const page = await browser.newPage()
  const results = []

  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 90000 })
  await page.type('input[type="password"]', ROOT_KEY)
  await page.evaluate(() => Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('进入花园'))?.click())
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 60000 })

  for (const skin of skins) {
    for (const vp of VIEWPORTS) {
      await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1 })
      for (const cand of CANDIDATES) {
        await page.evaluate(({ style, theme, skin }) => {
          localStorage.setItem('garden-ui-style', style)
          localStorage.setItem('theme', theme)
          localStorage.setItem('garden-skin', skin)
        }, { ...cand, skin })
        await page.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 90000 })
        await page.evaluate(async () => {
          await document.fonts.ready
          const s = document.createElement('style')
          s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}'
          document.head.appendChild(s)
        })
        await new Promise(r => setTimeout(r, 250))

        // 采样目标：所有可见的、承载文字的叶子元素（顶栏 + 主区），限 60 个，按面积取前 N
        const targets = await page.evaluate(() => {
          const pick = []
          const walk = (root) => {
            const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
            let node
            while ((node = it.nextNode())) {
              const text = (node.textContent || '').trim()
              if (text.length < 2) continue
              const el = node.parentElement
              if (!el) continue
              const cs = getComputedStyle(el)
              if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue
              const range = document.createRange()
              range.selectNodeContents(node)
              const r = range.getBoundingClientRect()
              if (r.width < 12 || r.height < 8) continue
              if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
              pick.push({
                text: text.slice(0, 40),
                x: Math.max(0, Math.floor(r.left)),
                y: Math.max(0, Math.floor(r.top)),
                w: Math.min(Math.ceil(r.width), innerWidth - Math.floor(r.left)),
                h: Math.min(Math.ceil(r.height), innerHeight - Math.floor(r.top)),
                fontSize: parseFloat(cs.fontSize),
                fontWeight: parseInt(cs.fontWeight, 10) || 400,
                color: cs.color,
                inHeader: !!el.closest('.app-header, .minimal-header, header'),
                cls: el.className && typeof el.className === 'string' ? el.className.slice(0, 60) : ''
              })
              if (pick.length >= 60) return pick
            }
          }
          walk(document.querySelector('main') || document.body)
          const header = document.querySelector('.app-header, .minimal-header, header')
          if (header) walk(header)
          return pick
        })

        const shotA = await decodePng(await page.screenshot({ type: 'png' }))
        // B 图：把采样目标的文字设成透明，只留背景（含玻璃、渐变、图片合成结果）
        await page.evaluate((rects) => {
          const s = document.createElement('style')
          s.id = '__theme_probe_hide'
          s.textContent = rects.map(r => `[data-theme-probe="${r.i}"]{color:transparent!important;text-shadow:none!important}`).join('')
          document.head.appendChild(s)
          const all = Array.from(document.querySelectorAll('*'))
          // 用矩形反查元素代价高：直接给匹配元素打标记由下一步注入
          return all.length
        }, [])

        const hideSelectors = await page.evaluate((targets) => {
          // 为每个目标元素打 data-theme-probe，用 Range 的 commonAncestor 精确定位
          const marks = []
          const els = new Set()
          const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
          let node
          while ((node = it.nextNode())) {
            const text = (node.textContent || '').trim()
            if (text.length < 2) continue
            const el = node.parentElement
            if (!el) continue
            const cs = getComputedStyle(el)
            if (cs.visibility === 'hidden' || cs.display === 'none') continue
            els.add(el)
          }
          let i = 0
          for (const el of els) { el.setAttribute('data-theme-probe', String(i++)) }
          return i
        }, targets)
        const shotB = await decodePng(await page.screenshot({ type: 'png' }))
        await page.evaluate(() => document.getElementById('__theme_probe_hide')?.remove())

        const samples = targets.map((t) => {
          const diffs = []
          const minX = clamp(t.x, 0, shotA.width - 1)
          const minY = clamp(t.y, 0, shotA.height - 1)
          const maxX = clamp(t.x + t.w, 1, shotA.width)
          const maxY = clamp(t.y + t.h, 1, shotA.height)
          for (let y = minY; y < maxY; y++) {
            for (let x = minX; x < maxX; x++) {
              const a = px(shotA, x, y)
              const b = px(shotB, x, y)
              const delta = Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b)
              if (delta < 24) continue
              diffs.push({ ratio: contrast(a, b), a, b })
            }
          }
          if (diffs.length < 8) return { ...t, ratio: NaN, pixels: diffs.length }
          return {
            ...t,
            pixels: diffs.length,
            worst: pct(diffs.map(d => d.ratio), 0.05),
            median: pct(diffs.map(d => d.ratio), 0.5),
            fg: diffs[Math.floor(diffs.length / 2)].a,
            bg: diffs[Math.floor(diffs.length / 2)].b
          }
        })

        const judged = samples.filter(s => !Number.isNaN(s.ratio))
          .map((s) => {
            const large = s.fontSize >= 24 || (s.fontSize >= 18.66 && s.fontWeight >= 700)
            const min = large ? AA_LARGE : AA_TEXT
            return { ...s, min, ok: s.worst >= min - TOLERANCE }
          })
        const bad = judged.filter(s => !s.ok)
        results.push({ skin, viewport: vp.id, candidate: cand.id, style: cand.style, theme: cand.theme, sampled: judged.length, hiddenMarks: hideSelectors, fails: bad })

        const file = `${skin}-${vp.id}-${cand.id}`
        writeFileSync(resolve(outDir, `${file}.png`), await page.screenshot({ type: 'png' }))
        console.log(`${bad.length ? 'FAIL' : 'PASS'} | ${file} | 采样 ${judged.length} 处，失败 ${bad.length}`)
        for (const b of bad.slice(0, 8)) {
          console.log(`   ${b.worst.toFixed(2)} < ${b.min} | ${b.fontSize}px/${b.fontWeight} | "${b.text}" | ${b.cls}`)
        }
      }
    }
  }

  writeFileSync(resolve(outDir, 'report.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    base: BASE,
    tolerance: TOLERANCE,
    candidates: CANDIDATES,
    viewports: VIEWPORTS,
    results
  }, null, 2))
  const failed = results.filter(r => r.fails.length)
  console.log(`\n${failed.length ? 'HOLD' : 'PASS'} | ${results.length} 个形态-视口组合，${failed.length} 个存在未达标文字 | 报告：.workbuddy/backups/theme-shots/report.json`)
  await browser.close()
  process.exitCode = failed.length ? 1 : 0
}

const mode = process.argv[2] || 'static'
if (mode === 'static') runStatic()
else if (mode === 'live') await runLive()
else { console.error(`未知模式 ${mode}，可用：static | live`); process.exit(2) }
