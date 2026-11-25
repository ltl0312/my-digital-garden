// 从 docs/design/homepage-themes.v1.json 生成 8 套主题的首页静态预览（不改 app 代码）
// 用法：node docs/design/preview/build-preview.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PALETTES } from './palettes.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const SPEC = resolve(here, '../homepage-themes.v1.json')
const OUT = here
const spec = JSON.parse(readFileSync(SPEC, 'utf-8'))

/* ---------------- 工具 ---------------- */
const hex2rgb = (h) => {
  const s = h.replace('#', '')
  const n = s.length === 3 ? s.split('').map((c) => c + c).join('') : s
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)]
}
const rgba = (hex, a) => `rgba(${hex2rgb(hex).join(',')},${a})`

/* ---------------- 背景层 ---------------- */
function bgImage(t) {
  const parts = []
  const b = t.bg
  for (const L of b.layers || []) {
    if (L.type === 'radial' || L.type === 'blob') {
      const soft = L.type === 'blob' ? 100 : 70
      const inner = L.type === 'blob' ? 0 : 0
      parts.push(`radial-gradient(${L.size} ${L.size} at ${L.position}, ${rgba(L.color, L.opacity)} ${inner}%, ${rgba(L.color, 0)} ${soft}%)`)
    } else if (L.type === 'linear') {
      parts.push(`linear-gradient(${L.gradient})`)
    } else if (L.type === 'vignette') {
      parts.push(`radial-gradient(120% 90% at 50% 45%, ${rgba(L.color, 0)} 52%, ${rgba(L.color, L.opacity)} 100%)`)
    }
  }
  return parts.length ? parts.join(',') : 'none'
}

function gridCss(t) {
  const g = t.bg.grid
  if (!g) return { img: 'none', size: 'auto', fade: 'none' }
  if (g.style === 'dots') {
    return {
      img: `radial-gradient(circle, ${g.color} 1px, transparent 1.4px)`,
      size: `${g.size}px ${g.size}px`,
      fade: g.fade || 'none',
    }
  }
  const half = `${g.size}px`
  return {
    img: `linear-gradient(to right, ${g.color} 1px, transparent 1px), linear-gradient(to bottom, ${g.color} 1px, transparent 1px)`,
    size: `${half} ${half}, ${half} ${half}`,
    fade: g.fade || 'none',
  }
}

/* ---------------- 每套的主题变量 + 少量定点特例 ---------------- */
const SPECIAL = {
  prism: {
    h1Class: 'h1-grad',
    h1Grad: 'linear-gradient(96deg,#0A2540 0%,#3B3BD6 62%,#635BFF 100%)',
    numClass: 'num-grad',
    numGrad: 'linear-gradient(120deg,#0A2540,#635BFF)',
    barGrad: true,
    cardTop: 'linear-gradient(90deg,#635BFF 0%,#00D4FF 55%,#FF7AC6 100%)',
  },
  plain: { dotOnly: true, flatBar: true },
  carbon: { h1Rule: true, h2Index: true, monoNum: true, kickerMono: true },
  nocturne: { kickerMono: true, numAccent: true },
  paper: { serif: true },
  nightglass: { h1Class: 'h1-grad', h1Grad: 'linear-gradient(180deg,#FFFFFF 20%,#C4B5FD 100%)' },
  frost: {},
  rime: {},
}

/* 明暗两态解析：原生侧取 v1 JSON，另一侧取 palettes.mjs 覆盖 */
function variant(t, mode) {
  const ov = (PALETTES[t.id] || {})[mode]
  if (!ov) {
    // 原生侧的渐变令牌原本只活在 SPECIAL 里（渲染时合并），v2 规格里 extra 却是空的，
    // 于是生成器拿不到 --h1-grad，渐变字规则把标题抹成透明 —— 这里把令牌写进规格。
    const sp = SPECIAL[t.id] || {}
    const extra = {}
    if (sp.h1Grad) extra.h1Grad = sp.h1Grad
    if (sp.numGrad) extra.numGrad = sp.numGrad
    return { ...t, mode, cls: `t-${t.id}-${mode}`, extra, native: true, paletteNote: null }
  }
  return {
    ...t,
    mode,
    cls: `t-${t.id}-${mode}`,
    native: false,
    paletteNote: ov.note || null,
    tokens: { ...t.tokens, ...(ov.tokens || {}) },
    bg: { ...t.bg, ...(ov.bg || {}) },
    card: { ...t.card, ...(ov.card || {}) },
    extra: ov.extra || {},
  }
}

function themeVars(t) {
  const s = { ...(SPECIAL[t.id] || {}), ...(t.extra || {}) }
  const role = (r) => t.type.roles.find((x) => x.role === r) || {}
  const h1 = role('h1'), h2 = role('h2'), kk = role('kicker'), bd = role('body'), nm = role('num')
  const serif = t.type.family
  const sans = t.type.body_family || t.type.family
  const card = t.card
  const blur = card.blur || 0
  const sat = card.saturate || 1
  const shadow = /none/.test(card.shadow || '') ? 'none' : card.shadow
  const barH = t.hue_bar?.height ?? 3
  const nums = String(nm.size || 24)
  const v = []
  for (const [k, val] of Object.entries(t.tokens)) v.push(`  ${k}: ${val};`)
  v.push(`  --font: ${t.type.family};`)
  v.push(`  --font-body: ${sans};`)
  v.push(`  --font-mono: ${t.type.mono};`)
  v.push(`  --h1-family: ${s.serif ? serif : t.type.family};`)
  v.push(`  --h1-size: ${h1.size}px; --h1-weight: ${h1.weight}; --h1-tracking: ${h1.tracking || '0'}; --h1-leading: ${h1.leading || 1.1};`)
  v.push(`  --h2-size: ${h2.size}px; --h2-weight: ${h2.weight}; --h2-tracking: ${h2.tracking || '0'}; --h2-leading: ${h2.leading || 1.35}; --h2-family: ${s.serif ? serif : t.type.family};`)
  v.push(`  --kicker-size: ${kk.size}px; --kicker-weight: ${kk.weight}; --kicker-tracking: ${kk.tracking || '0'}; --kicker-color: var(${(kk.color || '--ink-3').replace('--', '--')});`)
  v.push(`  --kicker-transform: ${/uppercase/.test(kk.style || '') ? 'uppercase' : 'none'}; --kicker-style: ${/italic/.test(kk.style || '') ? 'italic' : 'normal'}; --kicker-family: ${/mono/.test(kk.style || '') ? t.type.mono : (s.serif ? serif : t.type.family)};`)
  v.push(`  --body-size: ${bd.size}px; --body-leading: ${bd.leading || 1.75}; --body-weight: ${bd.weight || 400};`)
  // 字面 hex 的角色色（如 nightglass 的 num=#FFFFFF）只在原生模式成立，扩展模式回落到 --ink
  const numColorRaw = nm.color || '--ink'
  const numColor = s.numAccent
    ? 'var(--accent-text)'
    : /^#|^rgb/.test(numColorRaw)
      ? (t.native ? numColorRaw : 'var(--ink)')
      : `var(${numColorRaw})`
  v.push(`  --num-size: ${nm.size}px; --num-weight: ${nm.weight}; --num-tracking: ${nm.tracking || '0'}; --num-family: ${s.monoNum ? t.type.mono : (s.serif || /serif/.test(nm.family || '') ? serif : t.type.family)}; --num-color: ${numColor};`)
  v.push(`  --card-bg: ${card.bg};`)
  v.push(`  --card-border: ${card.border};`)
  v.push(`  --card-radius: ${card.radius || '12px'};`)
  v.push(`  --card-shadow: ${shadow};`)
  v.push(`  --card-inner: ${card.inner_highlight || 'none'};`)
  v.push(`  --card-blur: ${blur}px;`)
  v.push(`  --card-sat: ${sat};`)
  v.push(`  --card-top: ${s.cardTop || 'none'};`)
  v.push(`  --h1-grad: ${s.h1Grad || 'none'};`)
  v.push(`  --num-grad: ${s.numGrad || 'none'};`)
  v.push(`  --bar-h: ${barH}px;`)
  v.push(`  --bar-radius: ${t.id === 'carbon' || t.id === 'nocturne' ? '0' : '2px'};`)
  v.push(`  --bg-img: ${bgImage(t)};`)
  const g = gridCss(t)
  v.push(`  --grid-img: ${g.img}; --grid-size: ${g.size}; --grid-fade: ${g.fade};`)
  v.push(`  --noise: ${t.bg.noise || 0};`)
  v.push(`  --bar-bg: ${s.barGrad ? `linear-gradient(90deg, hsl(var(--h) var(--hue-s) var(--hue-l)), color-mix(in srgb, #00D4FF 40%, hsl(var(--h) var(--hue-s) var(--hue-l))))` : `hsl(var(--h) var(--hue-s) var(--hue-l))`};`)
  v.push(`  --bar-opacity: ${t.id === 'paper' ? 0.7 : 1};`)
  v.push(`  --read-bg: ${t.extra?.readBg || (card.read_surface && t.id === 'rime' ? 'rgba(255,255,255,.72)' : (card.read_surface && t.id === 'nightglass' ? 'rgba(255,255,255,.08)' : 'var(--card-bg)'))};`)
  v.push(`  --bar-bg-color: ${t.extra?.barBg || (t.id === 'nocturne' ? 'rgba(5,5,6,.72)' : (t.id === 'nightglass' ? 'rgba(11,13,20,.55)' : (t.id === 'frost' ? 'rgba(255,255,255,.55)' : (t.id === 'rime' ? 'rgba(255,255,255,.42)' : 'var(--canvas)'))))};`)
  v.push(`  --fiber-img: ${t.bg.fiber || 'none'};`)
  v.push(`  --bar-blur: ${blur ? Math.min(blur, 20) : 0}px;`)
  v.push(`  --link: ${t.tokens['--edge-link'] || t.tokens['--accent-text']};`)
  return `.${t.cls}{\n${v.join('\n')}\n}`
}

/* ---------------- 共享样式 ---------------- */
const BASE_CSS = String.raw`
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#111}
.stage{position:relative;min-height:100vh;overflow:hidden;isolation:isolate;
  background:var(--canvas);color:var(--ink);font-family:var(--font-body);
  font-size:var(--body-size);line-height:var(--body-leading);-webkit-font-smoothing:antialiased}
.bg{position:absolute;inset:0;z-index:0;background-color:var(--canvas);background-image:var(--bg-img);background-repeat:no-repeat}
.gridl{position:absolute;inset:0;z-index:0;background-image:var(--grid-img);background-size:var(--grid-size);
  -webkit-mask-image:var(--grid-fade);mask-image:var(--grid-fade)}
.noise{position:absolute;inset:0;z-index:0;opacity:var(--noise);mix-blend-mode:overlay;pointer-events:none;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='160' height='160' filter='url(%23n)' opacity='0.55'/></svg>")}
.fiber{position:absolute;inset:0;z-index:0;pointer-events:none;background-image:var(--fiber-img)}

.topbar{position:relative;z-index:20;display:flex;align-items:center;gap:18px;height:56px;padding:0 32px;
  background:var(--bar-bg-color);border-bottom:1px solid var(--line);
  -webkit-backdrop-filter:blur(var(--bar-blur)) saturate(1.4);backdrop-filter:blur(var(--bar-blur)) saturate(1.4)}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;letter-spacing:-0.01em;font-size:14px}
.brand svg{display:block}
.nav{display:flex;gap:16px;margin-left:14px;font-size:12.5px;color:var(--ink-3)}
.nav .on{color:var(--ink)}
.spacer{flex:1}
.search{display:flex;align-items:center;gap:8px;height:30px;padding:0 10px;border:1px solid var(--line-strong);
  border-radius:8px;color:var(--ink-3);font-size:12px;background:var(--read-bg)}
kbd{font-family:var(--font-mono);font-size:10.5px;padding:1px 5px;border:1px solid var(--line);border-radius:4px;color:var(--ink-3)}
.moon{width:30px;height:30px;border:1px solid var(--line);border-radius:8px;display:grid;place-items:center;color:var(--ink-3)}

.page{position:relative;z-index:1;max-width:1120px;margin:0 auto;padding:44px 24px 72px}
header.hero .kicker{font-family:var(--kicker-family);font-size:var(--kicker-size);font-weight:var(--kicker-weight);
  letter-spacing:var(--kicker-tracking);text-transform:var(--kicker-transform);font-style:var(--kicker-style);
  color:var(--kicker-color);margin-bottom:12px}
h1{font-family:var(--h1-family);font-size:var(--h1-size);font-weight:var(--h1-weight);letter-spacing:var(--h1-tracking);
  line-height:var(--h1-leading);color:var(--ink);display:flex;align-items:center;gap:12px}
h1 .rule{display:inline-block;width:3px;height:calc(var(--h1-size) * .82);background:var(--accent);border-radius:1px}
.h1-grad{background:var(--h1-grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.lede{margin-top:12px;max-width:52ch;color:var(--ink-2);font-size:var(--body-size);line-height:var(--body-leading)}
.cta{display:flex;align-items:center;gap:10px;margin-top:22px}
.btn{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 16px;border-radius:8px;font-size:13px;font-weight:500;border:1px solid transparent}
.btn.primary{background:var(--accent);color:var(--accent-ink)}
.btn.ghost{background:transparent;border-color:var(--line-strong);color:var(--ink-2)}
.hero-right{display:flex;flex-direction:column;justify-content:center}

.grid{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:28px;align-items:start;margin-top:28px}
.card{position:relative;background:var(--card-bg);border:var(--card-border);border-radius:var(--card-radius);
  box-shadow:var(--card-shadow), var(--card-inner);
  -webkit-backdrop-filter:blur(var(--card-blur)) saturate(var(--card-sat));backdrop-filter:blur(var(--card-blur)) saturate(var(--card-sat))}
.card::before{content:'';position:absolute;left:0;right:0;top:0;height:3px;background:var(--card-top);
  border-radius:var(--card-radius) var(--card-radius) 0 0;pointer-events:none}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.stat{padding:14px 16px 13px}
.stat b{display:block;font-family:var(--num-family);font-size:var(--num-size);font-weight:var(--num-weight);
  letter-spacing:var(--num-tracking);font-variant-numeric:tabular-nums;line-height:1.12;color:var(--num-color)}
.num-grad{background:var(--num-grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.stat span{display:block;margin-top:6px;font-size:12px;color:var(--ink-3)}

h2{font-family:var(--h2-family);font-size:var(--h2-size);font-weight:var(--h2-weight);letter-spacing:var(--h2-tracking);
  line-height:var(--h2-leading);color:var(--ink);display:flex;align-items:baseline;gap:10px}
h2 .idx{font-family:var(--font-mono);font-size:11px;font-weight:500;color:var(--ink-3);letter-spacing:0.1em}
h2 .more{margin-left:auto;font-size:12px;font-weight:400;color:var(--accent-text);letter-spacing:0}
.blk{margin-top:26px}
.list{margin-top:12px;overflow:hidden;background:var(--read-bg);border:var(--card-border);border-radius:var(--card-radius);
  box-shadow:var(--card-shadow);-webkit-backdrop-filter:blur(var(--card-blur)) saturate(var(--card-sat));backdrop-filter:blur(var(--card-blur)) saturate(var(--card-sat))}
.row{display:flex;align-items:baseline;gap:10px;padding:11px 16px}
.row + .row{border-top:1px solid var(--line)}
.row .t{font-size:14px;color:var(--ink);letter-spacing:-0.01em}
.row .s{font-size:12px;color:var(--ink-3);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tag{font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid var(--line);color:var(--ink-3);white-space:nowrap}
.row .when{font-family:var(--font-mono);font-size:11px;color:var(--ink-3);white-space:nowrap}
.secs{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:12px}
.sec{position:relative;padding:16px 14px 13px;overflow:hidden}
.sec .bar{position:absolute;top:0;left:0;right:0;height:var(--bar-h);background:var(--bar-bg);opacity:var(--bar-opacity)}
.sec .nm{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:600;color:var(--ink)}
.dot{width:6px;height:6px;border-radius:50%;background:hsl(var(--h) var(--hue-s) var(--hue-l));flex:none;display:none}
.sec .cnt{margin-top:8px;font-family:var(--num-family);font-size:calc(var(--num-size) * .84);font-weight:var(--num-weight);
  color:var(--ink);font-variant-numeric:tabular-nums;line-height:1}
.sec .pct{position:absolute;right:14px;bottom:13px;font-family:var(--font-mono);font-size:11px;color:var(--ink-3)}
.sec .p{position:absolute;left:-13px;top:6px;opacity:0;pointer-events:none}
.sec .path{margin-top:6px;font-family:var(--font-mono);font-size:11px;color:var(--ink-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.types .sec{padding:14px}
.mat{margin-top:12px}
.mat .m{display:flex;align-items:center;gap:12px;padding:9px 0}
.mat .m + .m{border-top:1px solid var(--line)}
.mat .lb{width:64px;font-size:13px;color:var(--ink-2)}
.mat .track{flex:1;height:6px;border-radius:999px;background:var(--surface-3);overflow:hidden}
.mat .fill{height:100%;border-radius:999px}
.mat .n{font-family:var(--font-mono);font-size:11.5px;color:var(--ink-3);width:40px;text-align:right}
aside{display:flex;flex-direction:column;gap:14px}
aside .card{padding:14px 16px}
aside h3{font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:var(--ink-3);margin-bottom:10px;
  font-family:var(--font-mono)}
aside a{display:flex;justify-content:space-between;font-size:13px;color:var(--ink-2);padding:6px 0;text-decoration:none}
aside a:hover{color:var(--accent-text)}
.tags{display:flex;flex-wrap:wrap;gap:6px}
.tags span{font-size:11.5px;padding:2px 8px;border-radius:999px;background:var(--accent-soft);color:var(--accent-text);border:1px solid transparent}
.dl{display:grid;grid-template-columns:auto 1fr;gap:6px 10px;font-size:12px}
.dl dt{color:var(--ink-3)}
.dl dd{color:var(--ink-2);text-align:right;font-family:var(--font-mono);font-size:11.5px}
`

/* ---------------- 数据 ---------------- */
const SECTIONS = [
  ['前端', 160, 68, '68 篇 · 02-前端'],
  ['后端', 232, 54, '54 篇 · 03-后端'],
  ['数据库', 275, 41, '41 篇 · 04-数据库'],
  ['计算机基础', 195, 39, '39 篇 · 01-计算机基础'],
  ['DevOps', 32, 33, '33 篇 · 05-DevOps'],
  ['软件工程', 344, 22, '22 篇 · 06-软件工程'],
  ['跨域笔记', 88, 18, '18 篇 · 07-跨域'],
  ['工具链', 145, 8, '8 篇 · 08-工具链'],
  ['杂项', 220, 6, '6 篇 · 09-杂项'],
]
const NOTES = [
  ['pnpm workspace 的依赖提升边界', 'hoist 与 node-linker 的三个反直觉行为', '后端', '3 天前'],
  ['SQLite FTS5 trigram 的分词陷阱', '中文检索要 3 字起，2 字走 LIKE 兜底', '数据库', '5 天前'],
  ['把 68 个组件的阴影收敛成 3 个令牌', '阴影不是美术问题，是层级契约', '前端', '1 周前'],
  ['systemd 重启策略与 OOM 记忆', 'Restart=always 掩盖了内存泄漏', 'DevOps', '1 周前'],
  ['从 Bloom filter 到 Cuckoo filter', '删除操作是布隆过滤器的死穴', '计算机基础', '2 周前'],
  ['为什么我不再写 barrel file', '循环依赖与冷启动的双重税', '前端', '2 周前'],
]
const TYPES = [
  ['笔记', 168, 250], ['教程', 54, 240], ['参考', 33, 268], ['项目', 21, 150], ['复盘', 13, 30],
]
const MATS = [
  ['幼苗', 96, 'var(--seedling)'], ['生长中', 141, 'var(--growing)'], ['常青', 52, 'var(--evergreen)'],
]

const mark = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3v18M3 12h18" opacity=".25"/><circle cx="12" cy="12" r="6.2"/><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/></svg>`

function pageHTML(t, sheet) {
  const s = SPECIAL[t.id] || {}
  const h1 = s.h1Class ? `<span class="${s.h1Class}">拾光</span>` : (s.h1Rule ? `<i class="rule"></i>拾光` : '拾光')
  const secs = SECTIONS.map(([nm, h, n, path]) => `
      <div class="card sec" style="--h:${h}">
        ${t.id === 'plain' ? '' : '<div class="bar"></div>'}
        <div class="nm">${t.id === 'plain' ? '<span class="dot"></span>' : ''}${nm}</div>
        <div class="cnt">${n}</div>
        <div class="path">${path}</div>
        <div class="pct">${Math.round((n / 289) * 100)}%</div>
      </div>`).join('')
  const types = TYPES.map(([nm, n, h]) => `
      <div class="card sec" style="--h:${h}">
        ${t.id === 'plain' ? '' : '<div class="bar"></div>'}
        <div class="nm">${t.id === 'plain' ? '<span class="dot" style="display:block"></span>' : ''}${nm}</div>
        <div class="cnt">${n}</div>
        <div class="pct">${Math.round((n / 289) * 100)}%</div>
      </div>`).join('')
  const rows = NOTES.map(([title, sum, tg, when]) => `
        <div class="row"><span class="t">${title}</span><span class="s">${sum}</span><span class="tag">${tg}</span><span class="when">${when}</span></div>`).join('')
  const mats = MATS.map(([nm, n, c]) => `
        <div class="m"><span class="lb">${nm}</span><span class="track"><span class="fill" style="width:${Math.round((n / 289) * 100 * 1.9)}%;background:${c}"></span></span><span class="n">${n}</span></div>`).join('')

  return `
  <div class="bg"></div>
  <div class="gridl"></div>
  ${t.bg.fiber ? '<div class="fiber"></div>' : ''}
  <div class="noise"></div>

  <div class="topbar">
    <div class="brand">${mark}拾光</div>
    <div class="nav"><span class="on">首页</span><span>笔记</span><span>标签</span><span>图谱</span><span>关于</span></div>
    <div class="spacer"></div>
    <div class="search">搜索笔记 <kbd>⌘K</kbd></div>
    <div class="moon">◐</div>
  </div>

  <div class="page">
    <header class="hero">
      <p class="kicker">Non-linear Knowledge Sanctuary</p>
      <h1>${h1}</h1>
      <p class="lede">一座不按时间线生长的数字花园。289 篇笔记、1395 条双向链接，按目录、类型与成熟度编织成可以反复踩踏的小径。</p>
      <div class="cta">
        <a class="btn primary">全部笔记 →</a>
        <a class="btn ghost">搜索 <kbd>⌘K</kbd></a>
      </div>
    </header>

    <div class="grid">
      <div class="col">
        <div class="stats">
          <div class="card stat"><b${s.numClass ? ` class="${s.numClass}"` : ''}>289</b><span>笔记总数</span></div>
          <div class="card stat"><b${s.numClass ? ` class="${s.numClass}"` : ''}>1395</b><span>双向链接</span></div>
          <div class="card stat"><b${s.numClass ? ` class="${s.numClass}"` : ''}>42</b><span>孤立笔记</span></div>
          <div class="card stat"><b${s.numClass ? ` class="${s.numClass}"` : ''}>9</b><span>分区目录</span></div>
        </div>

        <section class="blk">
          <h2>最近更新<span class="more">全部 289 篇 →</span></h2>
          <div class="list">${rows}</div>
        </section>

        <section class="blk">
          <h2>${s.h2Index ? '<span class="idx">01</span>' : ''}按目录</h2>
          <div class="secs">${secs}</div>
        </section>

        <section class="blk types">
          <h2>${s.h2Index ? '<span class="idx">02</span>' : ''}按类型</h2>
          <div class="secs">${types}</div>
        </section>

        <section class="blk">
          <h2>${s.h2Index ? '<span class="idx">03</span>' : ''}按成熟度</h2>
          <div class="mat">${mats}</div>
        </section>
      </div>

      <aside>
        <div class="card">
          <h3>快速入口</h3>
          <a>浏览全部笔记 <span>289</span></a>
          <a>标签树 <span>74</span></a>
          <a>链接图谱 <span>—</span></a>
          <a>随机漫游 <span>↗</span></a>
        </div>
        <div class="card">
          <h3>常用标签</h3>
          <div class="tags"><span>Nuxt</span><span>TypeScript</span><span>SQLite</span><span>Vue</span><span>Docker</span><span>Rust</span><span>CSS</span><span>Nginx</span></div>
        </div>
        <div class="card">
          <h3>Vault 状态</h3>
          <dl class="dl">
            <dt>路径</dt><dd>/opt/garden/content</dd>
            <dt>笔记</dt><dd>289</dd>
            <dt>字数</dt><dd>1.42M</dd>
            <dt>最近索引</dt><dd>12 分钟前</dd>
            <dt>断链</dt><dd>0</dd>
          </dl>
        </div>
      </aside>
    </div>
  </div>`
}

/* ---------------- 输出 ---------------- */
const MODES = ['light', 'dark']
const ALL = spec.themes.flatMap((t) => MODES.map((m) => variant(t, m)))
const docCSS = BASE_CSS + '\n' + ALL.map(themeVars).join('\n')
writeFileSync(resolve(OUT, 'base.css'), docCSS, 'utf-8')

for (const rt of ALL) {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>拾光 · ${rt.name}（${rt.en}）· ${rt.mode} 预览</title>
<style>${docCSS}</style></head>
<body><div class="stage ${rt.cls}">${pageHTML(rt, false)}</div></body></html>`
  writeFileSync(resolve(OUT, `${rt.id}-${rt.mode}.html`), html, 'utf-8')
}

/* 联系表：每个模式一张，2 列 × 4 行，每格 0.4575 缩放 */
const sheetOf = (mode) => {
  const cells = spec.themes.map((t, i) => {
    const rt = variant(t, mode)
    const badge = rt.native ? '原生' : '扩展'
    return `
  <div class="cell">
    <div class="cap"><b>${String(i + 1).padStart(2, '0')}</b><span>${t.name}</span><em>${t.en} · ${t.route} · ${mode} · ${badge}</em></div>
    <div class="vp"><div class="stage ${rt.cls}">${pageHTML(rt, true)}</div></div>
  </div>`
  }).join('')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>拾光 · 8 套主题联系表 · ${mode}</title>
<style>${docCSS}
html,body{background:#0d0f14}
.wrap{padding:26px 26px 30px;font-family:Inter,'Microsoft YaHei',sans-serif}
.head{display:flex;align-items:baseline;gap:14px;color:#e9edf5;margin:0 0 20px 2px}
.head h1{font-size:20px;font-weight:700;letter-spacing:-0.02em;display:block}
.head span{font-size:12.5px;color:#8b93a3}
.grid-s{display:grid;grid-template-columns:repeat(2,659px);gap:22px;justify-content:center}
.cell{background:#151821;border:1px solid #232838;border-radius:12px;padding:10px;overflow:hidden}
.cap{display:flex;align-items:baseline;gap:8px;padding:2px 4px 9px;color:#c8d0df;font-size:12.5px}
.cap b{font-family:'JetBrains Mono',monospace;color:#5f6b80;font-weight:600}
.cap span{font-weight:600;color:#e6ebf4}
.cap em{font-style:normal;color:#6f7b8f;font-size:11.5px;margin-left:auto;font-family:'JetBrains Mono',monospace}
.vp{position:relative;width:659px;height:412px;overflow:hidden;border-radius:8px}
.vp .stage{position:absolute;top:0;left:0;width:1440px;height:900px;transform:scale(0.4575);transform-origin:top left;min-height:0}
</style></head><body><div class="wrap">
<div class="head"><h1>拾光 · 8 套主页主题 · ${mode === 'light' ? '明色' : '暗色'}</h1><span>1440×900 首屏 · 同一 DOM 结构，仅换设计令牌 · 每套均有明暗两态</span></div>
<div class="grid-s">${cells}</div></div></body></html>`
}
for (const m of MODES) writeFileSync(resolve(OUT, `sheet-${m}.html`), sheetOf(m), 'utf-8')

/* 16 套令牌快照，便于后续换肤实现直接对照 */
const v2 = {
  project: spec.project,
  version: '2.0-preview',
  note: 'v1 每套只定义一种模式；此快照补齐明暗两态。原生侧取 v1 tokens，扩展侧取 docs/design/preview/palettes.mjs。',
  themes: spec.themes.map((t) => ({
    id: t.id,
    name: t.name,
    en: t.en,
    route: t.route,
    native_mode: t.mode,
    modes: Object.fromEntries(MODES.map((m) => {
      const rt = variant(t, m)
      return [m, {
        native: rt.native,
        note: rt.paletteNote,
        tokens: rt.tokens,
        bg: rt.bg,
        card: {
          bg: rt.card.bg, blur: rt.card.blur, saturate: rt.card.saturate,
          border: rt.card.border, inner_highlight: rt.card.inner_highlight,
          radius: rt.card.radius, shadow: rt.card.shadow,
        },
        extra: rt.extra,
      }]
    })),
  })),
}
writeFileSync(resolve(OUT, '../theme-modes.v2.json'), JSON.stringify(v2, null, 2), 'utf-8')

mkdirSync(resolve(OUT, 'shots'), { recursive: true })
console.log('generated:', ALL.map((r) => `${r.id}-${r.mode}`).join(', '))
console.log('sheets: sheet-light.html, sheet-dark.html; spec: docs/design/theme-modes.v2.json')
