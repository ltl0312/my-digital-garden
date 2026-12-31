#!/usr/bin/env node
/**
 * 从设计规格生成 app/assets/css/skins.css
 * ---------------------------------------------------------------
 * 唯一数据源：docs/design/theme-modes.v2.json（16 个变体 = 8 套主题 × 亮/暗）
 * 产物：app/assets/css/skins.css（只写 html[data-skin="<8 个新 id>"] 规则，dawn/aurora 不受影响）
 *
 * 为什么要有生成器而不是手写 3000 行：
 *   1. 16 个变体的令牌必须与 docs/design 里的预览图逐字节一致，手抄一定会漂；
 *   2. 行为层（玻璃、卡片、焦点、降级）只写一次，用 :is(...) 命中 8 个 id，
 *      否则就是 8 份重复规则、8 个未来的漂移点；
 *   3. 改配色只改 palettes.mjs → 重跑 build-preview + 本脚本，两边永远同源。
 *
 * 运行：node scripts/design/gen-skins-css.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const SPEC = resolve(root, 'docs/design/theme-modes.v2.json')
const OUT = resolve(root, 'app/assets/css/skins.css')

const spec = JSON.parse(readFileSync(SPEC, 'utf8'))

/** 8 套新皮肤的 id（dawn / aurora 由 main.css 与 skin-aurora.css 自己负责） */
const IDS = spec.themes.map((t) => t.id)

/**
 * 规格里没有、但落码时必须补齐的令牌。
 * r-12 在 16 个变体里都没定义过 —— 不补的话它会一直沿用 dawn 的 12px，
 * 于是「锐直角」主题（plain / carbon / paper）会突然冒出一个 12px 圆角。
 */
const R12 = {
  frost: '14px', rime: '14px', prism: '12px', plain: '6px',
  nocturne: '10px', paper: '3px', carbon: '3px', nightglass: '14px'
}

/** 顶栏/图标栏玻璃强度。卡片本身不模糊时也要给顶栏一档模糊（否则顶栏变成纯色块） */
const GLASS = {
  frost: { blur: 24, sat: 1.4 }, rime: { blur: 16, sat: 1.6 }, prism: { blur: 14, sat: 1.5 },
  plain: { blur: 0, sat: 1 }, nocturne: { blur: 12, sat: 1.2 }, paper: { blur: 10, sat: 1.1 },
  carbon: { blur: 10, sat: 1.2 }, nightglass: { blur: 20, sat: 1.5 }
}

const stripNote = (s) => String(s ?? '').split('（')[0].trim()
const alpha = (color, a) => `color-mix(in srgb, ${color} ${Math.round(a * 100)}%, transparent)`
/** 合并多段 box-shadow，自动过滤 none，避免浏览器因 `none, 0 ...` 整条丢弃 */
const composeBoxShadow = (...parts) => {
  const valid = parts.map((p) => String(p ?? '').trim()).filter((p) => p && p !== 'none')
  return valid.length ? valid.join(', ') : 'none'
}

/** bg.layers → 一条 background 值 */
const layersToBg = (bg) => {
  const out = []
  for (const l of bg.layers || []) {
    if (l.type === 'linear' && l.gradient) out.push(`linear-gradient(${l.gradient})`)
    else if (l.type === 'vignette') out.push(`radial-gradient(120% 100% at 50% 50%, transparent 38%, ${alpha(l.color, l.opacity ?? 0.2)} 100%)`)
    else if (l.color) {
      const stop = l.type === 'blob' ? 0 : 0
      const end = l.type === 'blob' ? 68 : 70
      out.push(`radial-gradient(${l.size} ${l.size} at ${l.position}, ${alpha(l.color, l.opacity ?? 0.2)} ${stop}%, transparent ${end}%)`)
    }
  }
  return out.join(',\n    ') || 'none'
}

const gridToImage = (grid) => {
  if (!grid) return 'none'
  const c = grid.color
  if (grid.style === 'dots') return `radial-gradient(${c} 1px, transparent 1.1px)`
  return `linear-gradient(${c} 1px, transparent 1px), linear-gradient(90deg, ${c} 1px, transparent 1px)`
}

const NOISE = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='.55'/%3E%3C/svg%3E\")"

/** 一个变体的令牌块 */
const tokens = (theme, mode) => {
  const v = theme.modes[mode]
  const id = theme.id
  const g = GLASS[id]
  const card = v.card || {}
  const extra = v.extra || {}
  const shadow = stripNote(card.shadow)
  const lines = []

  for (const [k, val] of Object.entries(v.tokens)) lines.push(`  ${k}: ${val};`)
  lines.push(`  --r-12: ${R12[id]};`)

  // 卡片令牌：玻璃 / 实心两种形态都从 card 派生，组件只读令牌
  lines.push(`  --card-bg: ${card.bg || 'var(--surface)'};`)
  lines.push(`  --card-border: ${card.border || '1px solid var(--line)'};`)
  lines.push(`  --card-radius: ${card.radius || 'var(--r-16)'};`)
  lines.push(`  --card-blur: ${card.blur || 0}px;`)
  lines.push(`  --card-sat: ${card.saturate || 1};`)
  const cardInner = card.inner_highlight && card.inner_highlight !== 'none' ? card.inner_highlight : 'none'
  const cardShadow = shadow && shadow !== 'none' ? shadow : 'none'
  lines.push(`  --card-inner: ${cardInner};`)
  lines.push(`  --card-shadow: ${cardShadow};`)
  lines.push(`  --card-box-shadow: ${composeBoxShadow(cardInner, cardShadow)};`)
  lines.push(`  --card-hover-shadow: ${composeBoxShadow(cardInner, v.tokens['--shadow-2'] || 'var(--shadow-2)')};`)

  // 顶栏 / 图标栏玻璃
  lines.push(`  --glass: ${extra.barBg || (card.blur ? card.bg : `color-mix(in srgb, var(--surface) 88%, transparent)`)};`)
  lines.push(`  --glass-border: ${card.blur ? card.border.replace(/^1px solid /, '') : 'var(--line)'};`)
  lines.push(`  --glass-blur: ${g.blur}px;`)
  lines.push(`  --glass-sat: ${g.sat};`)
  // 阅读面板底色（列表行 hover / 引用块一类需要「比卡片浅一档」的地方）
  lines.push(`  --read-bg: ${extra.readBg || 'var(--surface-2)'};`)
  lines.push(`  --surface-glass: ${card.bg || 'var(--surface)'};`)
  // growing 语义色作文字时压自己的 10% 浅底对比度偏紧，亮色往深压、暗色往亮提（禁止错用 --evergreen）
  lines.push(`  --growing-ink: ${mode === 'dark' ? `color-mix(in srgb, ${v.tokens['--growing']} 82%, #FFFFFF)` : `color-mix(in srgb, ${v.tokens['--growing']} 82%, #000000)`};`)

  if (extra.cardTop) lines.push(`  --card-top: ${extra.cardTop};`)
  else lines.push(`  --card-top: none;`)
  if (extra.h1Grad) lines.push(`  --h1-grad: ${extra.h1Grad};`)
  else lines.push(`  --h1-grad: none;`)
  if (extra.numGrad) lines.push(`  --num-grad: ${extra.numGrad};`)
  else lines.push(`  --num-grad: none;`)
  // 主按钮渐变：暗色下主色更亮，混 30% 到 accent 的亮侧，白字/深字两端都过 AA
  // 主按钮渐变：亮侧往深里走（白字对比度只升不降），暗侧往浅里走但只混 12%，
  // 再多就会把深色 accent-ink 的对比度压到 4.5 以下
  lines.push(`  --accent-grad: linear-gradient(135deg, var(--accent) 0%, color-mix(in srgb, var(--accent) 78%, ${mode === 'dark' ? '#FFFFFF' : '#000000'}) 100%);`)

  // 环境层
  lines.push(`  --ambient-image: ${layersToBg(v.bg || {})};`)
  lines.push(`  --ambient-noise: ${v.bg?.noise || 0};`)
  lines.push(`  --ambient-fiber: ${v.bg?.fiber || 'none'};`)
  lines.push(`  --ambient-grid-image: ${gridToImage(v.bg?.grid)};`)
  lines.push(`  --ambient-grid-size: ${v.bg?.grid ? `${v.bg.grid.size}px ${v.bg.grid.size}px` : 'auto'};`)
  lines.push(`  --ambient-grid-fade: ${v.bg?.grid?.fade || 'none'};`)

  lines.push(`  color-scheme: ${mode === 'dark' ? 'dark' : 'light'};`)
  return lines.join('\n')
}

const block = (theme) => {
  const sel = (m) => (m === 'dark' ? `html.dark[data-skin="${theme.id}"]` : `html[data-skin="${theme.id}"]`)
  return [
    `/* ---- ${theme.name} ${theme.en} · 亮 ${theme.native_mode === 'light' ? '（原生）' : '（扩展）'} ---- */`,
    `${sel('light')} {\n${tokens(theme, 'light')}\n}`,
    '',
    `/* ---- ${theme.name} ${theme.en} · 暗 ${theme.native_mode === 'dark' ? '（原生）' : '（扩展）'} ---- */`,
    `${sel('dark')} {\n${tokens(theme, 'dark')}\n}`
  ].join('\n')
}

/* 渐变字：只有「本变体确实定义了 --h1-grad」的主题才出规则。
   原来写死 prism / nightglass 两个 id，一旦某侧没有渐变令牌，background-image:none 配
   text-fill-color:transparent 会把整段标题抹成不可见（流彩亮色就是这么坏的，能选中但看不见）。 */
const GRAD_RULES = spec.themes
  .flatMap((t) =>
    ['light', 'dark'].flatMap((m) => {
      if (!(t.modes[m].extra || {}).h1Grad) return []
      const sel = m === 'dark' ? `html.dark[data-skin="${t.id}"]` : `html[data-skin="${t.id}"]:not(.dark)`
      return [`${sel} :is(h1, .h1-grad),
${sel} .h1-grad {
  background-image: var(--h1-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
}`]
    })
  )
  .join('\n\n')

const IS = `:is(${IDS.map((id) => `html[data-skin="${id}"]`).join(', ')})`
const IS_DARK = `:is(${IDS.map((id) => `html.dark[data-skin="${id}"]`).join(', ')})`
/** 仅包含实际定义了噪点或纸纹的主题，避免 plain 等纯色皮肤强行常驻全屏 SVG feTurbulence */
const NOISE_IDS = spec.themes
  .filter((t) => ['light', 'dark'].some((m) => (t.modes[m]?.bg?.noise || 0) > 0 || (t.modes[m]?.bg?.fiber && t.modes[m]?.bg?.fiber !== 'none')))
  .map((t) => t.id)
const IS_NOISE = NOISE_IDS.length ? `:is(${NOISE_IDS.map((id) => `html[data-skin="${id}"]`).join(', ')})` : ''
const IS_NOISE_DARK = NOISE_IDS.length ? `:is(${NOISE_IDS.map((id) => `html.dark[data-skin="${id}"]`).join(', ')})` : ''
/** 仅包含卡片真正需要毛玻璃的主题（blur > 0），避免对 blur(0px) 元素无谓创建 GPU 合成层 */
const GLASS_CARD_IDS = spec.themes
  .filter((t) => ['light', 'dark'].some((m) => (t.modes[m]?.card?.blur || 0) > 0))
  .map((t) => t.id)
const IS_GLASS_CARD = GLASS_CARD_IDS.length ? `:is(${GLASS_CARD_IDS.map((id) => `html[data-skin="${id}"]`).join(', ')})` : ''

const css = `/* =============================================================================
   skins.css —— 8 套新主题的令牌层与行为层（自动生成，勿手改）
   -----------------------------------------------------------------------------
   生成：node scripts/design/gen-skins-css.mjs
   数据源：docs/design/theme-modes.v2.json（8 套 × 亮/暗 = 16 变体）

   纪律：
   1. 本文件只命中 8 个新 id；dawn（main.css）与 aurora（skin-aurora.css）
      各自那份文件仍是它们唯一的所有者，这里一条规则都不覆盖它们。
   2. 皮肤轴 = html[data-skin]，明暗轴 = html.dark，两轴正交：每个变体都在
      「浅色块」与「html.dark 块」里各写一份完整令牌，不做「继承再覆盖少量」——
      一旦依赖继承，切到暗色就会漏掉某个没覆盖的令牌，出现亮底黑字。
   3. 行为层（玻璃 / 卡片 / 焦点 / 降级）只写一次，用 ${IS.length ? ':is(...)' : ''} 命中 8 个 id：
      这是「一份所有者」，不是 8 份复制。
   4. 玻璃一律给 .rounded-card 但**排除浮层**（下拉菜单 / 弹窗 / 固定定位面板）：
      浮层底下的内容是正文，半透明会让两段文字叠在一起。
   ============================================================================= */

/* ============================ 1. 令牌层 ============================ */
${spec.themes.map(block).join('\n\n')}

/* ============================ 2. 环境层 ============================
   .skin-ambient 挂在三套 V2 骨架的根节点里（AppShellMinimal / Workbench / Editorial）。
   它只在 data-skin 命中这 8 个 id 时显示；dawn 保持零装饰、aurora 用自己那份。 */
.skin-ambient { display: none; }

${IS} .skin-ambient {
  display: block;
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: var(--ambient-image);
  opacity: 0.9;
}

/* 纸纹 / 噪点：仅对确实启用了噪点/纸纹的主题输出，避免 plain 等极简主题背负全屏 feTurbulence 开销 */
${IS_NOISE ? `${IS_NOISE} .skin-ambient::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image: var(--ambient-fiber), ${NOISE};
  background-size: auto, 120px 120px;
  opacity: var(--ambient-noise);
  mix-blend-mode: multiply;
}

${IS_NOISE_DARK} .skin-ambient::before {
  mix-blend-mode: screen;
  opacity: var(--ambient-noise);
}` : ''}

/* 点阵 / 网格：碳纤维与夜航的「技术感」来源，用 mask 让边缘淡出，避免硬边 */
${IS} .skin-ambient::after {
  content: '';
  position: absolute;
  inset: 0;
  background-image: var(--ambient-grid-image);
  background-size: var(--ambient-grid-size);
  -webkit-mask-image: var(--ambient-grid-fade);
  mask-image: var(--ambient-grid-fade);
  opacity: 0.9;
}

/* 主题切换期间：环境层淡出淡入，避免整块背景硬闪 */
html.theme-switching .skin-ambient,
html.skin-vt .skin-ambient {
  transition: opacity var(--dur-2) var(--ease);
}

/* ============================ 3. 玻璃体 ============================
   顶栏与图标栏。::before 独立图层是硬性要求（见 app-v2.css 的注释）：
   模糊挂在容器本身上时，容器内每敲一个字都会重算整条顶栏的背景模糊。 */
${IS} .minimal-header::before {
  background: var(--glass);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-sat));
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-sat));
  border-bottom: 1px solid var(--glass-border);
}

${IS} .minimal-header,
${IS} .app-header {
  background: transparent;
}

${IS} .app-rail,
${IS} .minimal-rail {
  background: var(--glass);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-sat));
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-sat));
  border-right-color: var(--glass-border);
}

/* ============================ 4. 卡片层 ============================
   不在通用 .rounded-card 上施加 backdrop-filter（列表每行都是 .rounded-card，滚动时会堆叠几十层模糊合成层）。
   仅显式标记 .skin-glass-panel 的仪表盘/容器卡片在毛玻璃主题下开启 backdrop-filter，且带 @supports 降级。 */
${IS} .rounded-card {
  background: var(--card-bg);
  border: var(--card-border);
  border-radius: var(--card-radius);
  box-shadow: var(--card-box-shadow);
}

${IS_GLASS_CARD ? `${IS_GLASS_CARD} .skin-glass-panel {
  -webkit-backdrop-filter: blur(var(--card-blur)) saturate(var(--card-sat));
  backdrop-filter: blur(var(--card-blur)) saturate(var(--card-sat));
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  ${IS_GLASS_CARD} .skin-glass-panel {
    background: var(--surface);
  }
}` : ''}

/* 浮层必须不透明：下拉 / 菜单 / 弹窗底下的内容是正文，半透明会两段文字叠一起 */
${IS} .rounded-card:is(.fixed, .absolute),
${IS} .rounded-card[role="menu"],
${IS} .rounded-card[role="dialog"],
${IS} .rounded-card[role="listbox"] {
  background: var(--surface);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  box-shadow: var(--shadow-3);
}

/* 卡片顶部渐变条（流彩）：inset 阴影跟随圆角，不会像 border-image 那样切掉圆角 */
${IS} .rounded-card:not(:is(.fixed, .absolute)):not([role="menu"]):not([role="dialog"]) {
  background-image: var(--card-top);
  background-repeat: no-repeat;
  background-size: 100% 3px;
  background-position: top left;
}

/* 只有链接卡片做抬升，弹层与面板不动 */
${IS} a.rounded-card {
  transition:
    transform var(--dur-2) var(--ease),
    box-shadow var(--dur-2) var(--ease),
    border-color var(--dur-2) var(--ease),
    background-color var(--dur-2) var(--ease);
}

${IS} a.rounded-card:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--accent) 32%, var(--line));
  box-shadow: var(--card-hover-shadow);
}

/* ============================ 5. 交互 ============================ */
${IS} :focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  box-shadow: 0 0 0 4px var(--accent-soft);
}

${IS} button:not(:disabled):active {
  transform: scale(0.97);
}

${IS} input:focus,
${IS} textarea:focus {
  outline: 2px solid transparent;
  border-color: color-mix(in srgb, var(--accent) 65%, transparent);
  box-shadow: 0 0 0 4px var(--accent-soft);
}

${IS} .bg-accent {
  background-image: var(--accent-grad);
}

${IS} ::selection {
  background: color-mix(in srgb, var(--accent) 22%, transparent);
  color: var(--ink);
}

${IS} ::-webkit-scrollbar { width: 10px; height: 10px; }
${IS} ::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--ink-3) 32%, transparent);
  background-clip: padding-box;
  border: 2px solid transparent;
  border-radius: 9999px;
}
${IS} ::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--accent) 58%, transparent);
  background-clip: padding-box;
}

/* ============================ 6. 签名层 ============================
   每套主题只留 1~2 个「不像别人」的记号，多了就会互相抵消。 */

/* 宣纸：标题用衬线，正文仍用无衬线（整站换衬线会让 12px 界面字糊成一团） */
html[data-skin="paper"] :is(h1, h2, h3, .prose h1, .prose h2, .prose h3) {
  font-family: var(--font-serif);
  letter-spacing: 0;
}
html[data-skin="paper"] .prose { font-size: 16px; line-height: 1.92; }

/* 流彩 / 夜琉璃：标题走渐变字（逐变体生成，见 GRAD_RULES）。两个 -webkit 属性缺一不可，
   只写 background-clip 时 Chromium 仍会把文字画成实心色，渐变看不见。 */
${GRAD_RULES}

/* 素笺：零装饰。圆点色相保持可见（--hue-s 不再是 0%，见规格修订），但卡片无阴影无模糊 */
html[data-skin="plain"] .rounded-card { box-shadow: none; }
html[data-skin="plain"] .prose { font-size: 15px; }

/* 终端青：等宽字体用在数字与时间戳上，这是它唯一的排版记号 */
html[data-skin="carbon"] :is(time, .tabular-nums, [data-num]) {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
}

/* 夜航：正文行高收紧，配高对比荧光色，读起来更像终端而不是杂志 */
html[data-skin="nocturne"] .prose { line-height: 1.8; }

/* ============================ 7. 降级 ============================ */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  ${IS} .minimal-header::before,
  ${IS} .app-rail,
  ${IS} .minimal-rail { background: var(--surface); }
  ${IS} .rounded-card { background: var(--surface); }
}

@media (prefers-reduced-motion: reduce) {
  ${IS} .rounded-card,
  ${IS} a.rounded-card { transition: none; }
  ${IS} a.rounded-card:hover { transform: none; }
}

/* 窄屏：玻璃降到低模糊（合成层开销与滚动帧率直接相关），环境光只留最淡一层 */
@media (max-width: 640px) {
  ${IS} .minimal-header::before,
  ${IS} .app-rail,
  ${IS} .minimal-rail {
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
  }
  ${IS} .rounded-card {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    background: color-mix(in srgb, var(--surface) 94%, transparent);
  }
  ${IS} .skin-ambient { opacity: 0.55; }
}

/* 打印：玻璃、环境光、点阵一律不进纸 */
@media print {
  .skin-ambient { display: none !important; }
  ${IS} .rounded-card {
    background: #fff !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }
}
`

writeFileSync(OUT, css, 'utf8')
const kb = (Buffer.byteLength(css, 'utf8') / 1024).toFixed(1)
console.log(`skins.css written: ${IDS.length} skins × 2 modes, ${kb} KB → ${OUT}`)
