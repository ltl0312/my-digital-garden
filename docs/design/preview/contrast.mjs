// 16 套（8 主题 × 明暗）令牌层对比度校验：WCAG 2.1 相对亮度 + alpha 合成
// 用法：node docs/design/preview/contrast.mjs        → 表格 + 写 docs/design/theme-contrast-16.md
// 任一 FAIL → 退出码 1（可直接进 CI）
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const spec = JSON.parse(readFileSync(resolve(here, '../theme-modes.v2.json'), 'utf-8'))

/* ---------- 颜色解析 ---------- */
function parse(c) {
  if (!c) return null
  const s = String(c).trim()
  let m = s.match(/^#([0-9a-f]{3,8})$/i)
  if (m) {
    let h = m[1]
    if (h.length === 3) h = h.split('').map((x) => x + x).join('')
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 }
  }
  m = s.match(/^rgba?\(([^)]+)\)$/i)
  if (m) {
    const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number)
    return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }
  }
  return null
}
const over = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
})
const lum = (c) => {
  const f = (v) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
}
const ratio = (a, b) => {
  const la = lum(a), lb = lum(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/* ---------- 校验项 ---------- */
const CHECKS = [
  ['正文 --ink / 画布', 'ink', 'canvas', 12],
  ['次级 --ink-2 / 画布', 'ink-2', 'canvas', 7],
  ['三级 --ink-3 / 画布', 'ink-3', 'canvas', 4.5],
  ['--ink / 卡片', 'ink', 'card', 12],
  ['--ink-2 / 卡片', 'ink-2', 'card', 7],
  ['--ink-3 / 卡片', 'ink-3', 'card', 4.5],
  ['--accent-text / 画布', 'accent-text', 'canvas', 4.5],
  ['--accent-text / 卡片', 'accent-text', 'card', 4.5],
  ['--accent-ink / --accent', 'accent-ink', 'accent', 4.5],
  ['--ink / --surface-2', 'ink', 'surface-2', 10],
  ['--growing / 卡片', 'growing', 'card', 4.5],
  ['--seedling / 卡片', 'seedling', 'card', 4.5],
  ['--evergreen / 卡片', 'evergreen', 'card', 4.5],
  ['--danger / 卡片', 'danger', 'card', 4.5],
  ['--edge-link / 卡片（图形边）', 'edge-link', 'card', 3],
  ['--line-strong / 卡片（边框）', 'line-strong', 'card', 3],
]

const rows = []
let fails = 0
for (const t of spec.themes) {
  for (const mode of ['light', 'dark']) {
    const v = t.modes[mode]
    const tk = v.tokens
    const canvas = parse(tk['--canvas'])
    const cardRaw = parse(v.card.bg) || parse(tk['--surface'])
    const card = over(cardRaw, canvas)
    const surface2 = over(parse(tk['--surface-2']), canvas)
    const accent = parse(tk['--accent'])
    const get = (k) => {
      if (k === 'canvas') return canvas
      if (k === 'card') return card
      if (k === 'surface-2') return surface2
      if (k === 'accent') return accent
      const p = parse(tk[`--${k}`])
      return p && p.a < 1 ? over(p, card) : p
    }
    const cells = []
    for (const [label, fgK, bgK, min] of CHECKS) {
      const fg = get(fgK), bg = get(bgK)
      if (!fg || !bg) {
        cells.push({ label, ok: null, val: NaN, min })
        continue
      }
      const r = ratio(fg, bg)
      const ok = r >= min
      if (!ok) fails++
      cells.push({ label, ok, val: r, min })
    }
    rows.push({ id: t.id, name: t.name, mode, native: v.native, cells })
  }
}

/* ---------- 输出 ---------- */
const f2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : '—')
const lines = []
lines.push('# 拾光 · 8 套主题 × 明暗两态 · 令牌层对比度校验', '')
lines.push(`生成时间：${new Date().toISOString().slice(0, 19).replace('T', ' ')}（本机时区）`)
lines.push('')
lines.push('判定口径：WCAG 2.1 相对亮度比；`--card` 为 `card.bg` 按 alpha 合成到 `--canvas` 之后的结果（玻璃卡不是纯色，必须合成后测）。')
lines.push('阈值：正文 12 / 次级 7 / 三级 4.5 / 强调文字 4.5 / 语义色 4.5 / 图形边与边框 3（WCAG 1.4.11）。')
lines.push('')
lines.push('| # | 主题 | 模式 | 来源 | ' + CHECKS.map((c) => c[0].split(' ')[0] + ' ' + c[0].split(' ')[1]).join(' | ') + ' | 结论 |')
lines.push('| --- | --- | --- | --- | ' + CHECKS.map(() => '---').join(' | ') + ' | --- |')
rows.forEach((r, i) => {
  const bad = r.cells.filter((c) => c.ok === false).length
  lines.push(
    `| ${i + 1} | ${r.name} \`${r.id}\` | ${r.mode} | ${r.native ? '原生 v1' : '扩展 v2'} | ` +
      r.cells.map((c) => (c.ok === null ? '—' : `${f2(c.val)}${c.ok ? '' : ' ✗'}`)).join(' | ') +
      ` | ${bad ? `${bad} 项未过` : '全部通过'} |`
  )
})
lines.push('')
const total = rows.length * CHECKS.length
lines.push(`合计 **${total}** 项断言：通过 **${total - fails}**，未通过 **${fails}**。`)
lines.push('')
if (fails) {
  lines.push('## 未通过明细', '')
  rows.forEach((r) => {
    r.cells.filter((c) => c.ok === false).forEach((c) => {
      lines.push(`- \`${r.id}\` ${r.mode} · ${c.label} = ${f2(c.val)}（需 ≥ ${c.min}）`)
    })
  })
  lines.push('')
}
writeFileSync(resolve(here, '../../theme-contrast-16.md'), lines.join('\n'), 'utf-8')

for (const r of rows) {
  const bad = r.cells.filter((c) => c.ok === false)
  console.log(`${r.id}-${r.mode}`.padEnd(20), bad.length ? `${bad.length} FAIL: ` + bad.map((b) => `${b.label}=${f2(b.val)}<${b.min}`).join('; ') : 'PASS')
}
console.log(`\n${total - fails}/${total} passed → docs/design/theme-contrast-16.md`)
process.exit(fails ? 1 : 0)
