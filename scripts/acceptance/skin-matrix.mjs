#!/usr/bin/env node
/**
 * 皮肤矩阵自检 —— 「加了皮肤但某处没跟上」的四个断点，一次全查。
 *
 * 这套检查存在的原因：皮肤清单现在有四个消费者（shared/skins.ts、首帧内联脚本、
 * 切换器 UI、生成出来的 app/assets/css/skins.css），任何一处漏改，症状都不报错：
 *   · 漏 skins.css        → 选得中，但页面完全不变（看起来像"没生效"，最难查）
 *   · 漏首帧白名单        → 冷启动先闪一帧 dawn，然后跳成目标皮肤
 *   · 漏 SKIN_META        → 有样式，但切换器里没有这一项（等于不存在）
 *   · 只写亮色块          → 切到暗色时令牌缺失，漏出 :root 的 dawn 值（亮底黑字）
 *
 * 用法：node scripts/acceptance/skin-matrix.mjs            （人类可读）
 *       node scripts/acceptance/skin-matrix.mjs --json     （机器可读）
 * 退出码：0 全绿；1 有 FAIL。
 */
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(resolve(root, p), 'utf8')

const rows = []
const push = (level, name, detail) => rows.push({ level, name, detail })

// ---------- 1. shared/skins.ts 是唯一所有者 ----------
const skinsTs = read('shared/skins.ts')
const idsBlock = skinsTs.match(/export const SKIN_IDS = \[([\s\S]*?)\] as const/)?.[1] ?? ''
const ids = [...idsBlock.matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
if (ids.length === 0) push('FAIL', 'SKIN_IDS 可解析', 'shared/skins.ts 里没找到 SKIN_IDS 数组')
else push('PASS', 'SKIN_IDS 可解析', `${ids.length} 个：${ids.join(', ')}`)

const metaBlock = skinsTs.match(/export const SKIN_META: readonly SkinMeta\[\] = \[([\s\S]*?)\] as const/)?.[1] ?? ''
const metaIds = [...metaBlock.matchAll(/id: '([a-z-]+)'/g)].map((m) => m[1])
const missingMeta = ids.filter((id) => !metaIds.includes(id))
const extraMeta = metaIds.filter((id) => !ids.includes(id))
push(missingMeta.length || extraMeta.length ? 'FAIL' : 'PASS', 'SKIN_IDS ↔ SKIN_META 一一对应',
  missingMeta.length || extraMeta.length
    ? `只在 IDS：${missingMeta.join(',') || '—'}；只在 META：${extraMeta.join(',') || '—'}`
    : `${metaIds.length} 项对齐`)

// ---------- 2. 设计规格（theme-modes.v2.json） ----------
const modes = JSON.parse(read('docs/design/theme-modes.v2.json'))
const specIds = modes.themes.map((t) => t.id)
const newIds = ids.filter((id) => id !== 'dawn' && id !== 'aurora')
const noSpec = newIds.filter((id) => !specIds.includes(id))
const orphanSpec = specIds.filter((id) => !ids.includes(id))
push(noSpec.length || orphanSpec.length ? 'FAIL' : 'PASS', 'SKIN_IDS ↔ theme-modes.v2.json 一一对应',
  noSpec.length || orphanSpec.length
    ? `缺规格：${noSpec.join(',') || '—'}；规格里多出：${orphanSpec.join(',') || '—'}`
    : `${specIds.length} 套规格对齐`)

const specBadMode = modes.themes
  .filter((t) => !t.modes?.light || !t.modes?.dark)
  .map((t) => t.id)
push(specBadMode.length ? 'FAIL' : 'PASS', '每套规格都有亮/暗两态',
  specBadMode.length ? `缺：${specBadMode.join(',')}` : `${modes.themes.length} 套 × 2 态齐备`)

// ---------- 3. 生成出来的 skins.css ----------
const css = read('app/assets/css/skins.css')
const lightBlocks = new Set([...css.matchAll(/html\[data-skin="([a-z-]+)"\]\s*\{/g)].map((m) => m[1]))
const darkBlocks = new Set([...css.matchAll(/html\.dark\[data-skin="([a-z-]+)"\]\s*\{/g)].map((m) => m[1]))
const cssMissingLight = newIds.filter((id) => !lightBlocks.has(id))
const cssMissingDark = newIds.filter((id) => !darkBlocks.has(id))
push(cssMissingLight.length ? 'FAIL' : 'PASS', 'skins.css 亮色令牌块',
  cssMissingLight.length ? `缺：${cssMissingLight.join(',')}` : `${newIds.length}/${newIds.length}`)
push(cssMissingDark.length ? 'FAIL' : 'PASS', 'skins.css 暗色令牌块',
  cssMissingDark.length ? `缺：${cssMissingDark.join(',')}` : `${newIds.length}/${newIds.length}`)

// 令牌键集必须逐块一致：少一个键就会在某一态漏出 :root 的 dawn 值
const required = ['--canvas', '--surface', '--ink', '--ink-2', '--ink-3', '--line', '--line-strong',
  '--accent', '--accent-text', '--accent-ink', '--glass-blur', '--card-bg']
const perBlock = [...css.matchAll(/html(?:\.dark)?\[data-skin="([a-z-]+)"\]\s*\{([\s\S]*?)\n\}/g)]
  .map((m) => ({ id: m[1], keys: new Set([...m[2].matchAll(/(--[a-z0-9-]+):/g)].map((k) => k[1])) }))
const thin = perBlock.filter((b) => required.some((k) => !b.keys.has(k)))
push(thin.length ? 'FAIL' : 'PASS', '每个令牌块都写全关键键',
  thin.length ? `偏薄：${thin.map((b) => b.id).join(',')}` : `${perBlock.length} 块 × ${required.length} 个关键键`)

// dawn / aurora 不许被生成物覆盖（各自文件的唯一所有者）
const owned = [...lightBlocks, ...darkBlocks].filter((id) => id === 'dawn' || id === 'aurora')
push(owned.length ? 'FAIL' : 'PASS', 'skins.css 不触碰 dawn / aurora',
  owned.length ? `越界：${owned.join(',')}` : '只写 8 个新 id')

// ---------- 4. 首帧内联脚本与 css 顺序 ----------
const nuxtCfg = read('nuxt.config.ts')
const fouc = nuxtCfg.match(/innerHTML: `([\s\S]*?)`,/)?.[1] ?? ''
push(fouc.includes('${JSON.stringify(SKIN_IDS)}') ? 'PASS' : 'FAIL', 'FOUC 白名单由 SKIN_IDS 生成',
  fouc.includes('${JSON.stringify(SKIN_IDS)}')
    ? '内联脚本里没有第二份手写 id 列表'
    : '疑似又写死了白名单：应与 shared/skins.ts 同源')

const cssArr = nuxtCfg.match(/css: \[([\s\S]*?)\],/)?.[1] ?? ''
const cssList = [...cssArr.matchAll(/'([^']+)'/g)].map((m) => m[1])
const idxSkins = cssList.findIndex((p) => p.endsWith('skins.css'))
push(idxSkins === cssList.length - 1 && idxSkins > 0 ? 'PASS' : 'FAIL', 'skins.css 排在 css 数组末尾',
  idxSkins < 0 ? '没被引入！' : `位置 ${idxSkins + 1}/${cssList.length}`)

// ---------- 5. UI 入口 ----------
const toggle = read('app/components/SkinToggle.vue')
push(/skin-toggle/.test(toggle) ? 'PASS' : 'FAIL', '切换器保留 .skin-toggle 类名',
  /skin-toggle/.test(toggle) ? 'AppShellMinimal 的窄屏隐藏规则仍能命中' : '窄屏会露出半个切换器')
push(/v-for="item in SKIN_META"|v-for="item in g\.items"/.test(toggle) ? 'PASS' : 'FAIL',
  '切换器按 SKIN_META 渲染（不是手写列表）',
  /v-for="item in g\.items"/.test(toggle) ? '走分组渲染' : /SKIN_META/.test(toggle) ? '走 SKIN_META' : '疑似手写')

// ---------- 输出 ----------
const fails = rows.filter((r) => r.level === 'FAIL')
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ok: fails.length === 0, total: rows.length, fails, rows }, null, 2))
} else {
  for (const r of rows) console.log(`${r.level === 'PASS' ? '✓' : '✗'} ${r.name} — ${r.detail}`)
  console.log(`\n${rows.length - fails.length}/${rows.length} passed`)
}
process.exit(fails.length === 0 ? 0 : 1)
