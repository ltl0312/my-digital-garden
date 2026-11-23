// 第一批（切换骨架 + 方案 A / v2-minimal）验收
//
// 用法：
//   GARDEN_BASE=http://127.0.0.1:3100 node scripts/acceptance/v2-verify.mjs
//   截图输出：.workbuddy/backups/v2-shots/
//
// 覆盖：SSR 首屏风格命中（按账号 Cookie）· 风格轴 × 皮肤轴正交 · 一键切换连续性
//      （路由/哨兵/history/滚动）· 未保存草稿跨版存活 · 隐藏 V2 列表不吞键盘 ·
//      窄屏账户面板 dialog 语义与焦点归位 · reduce 下无过渡类残留 · 无未捕获 JS 错误。
// 说明：风格只有两档 `classic | v2-minimal`，页面标记为 `data-style` / `data-app`(v1|v2) /
//      `data-shell`(v1|minimal)；偏好按账号存 Cookie（SSR 首帧就命中），localStorage 只做镜像。
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BASE, ROOT_KEY, CHROME, PROJECT_ROOT, loadPuppeteer } from './_env.mjs'

if (!ROOT_KEY) {
  console.error('[v2] 缺少登录密钥：请创建 .env.acceptance 或设置 GARDEN_ROOT_KEY')
  process.exit(1)
}

const OUT = resolve(PROJECT_ROOT, '.workbuddy/backups/v2-shots')
mkdirSync(OUT, { recursive: true })

const results = []
const log = (id, ok, extra = '') => {
  results.push({ id, ok, extra })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${extra ? ' | ' + extra : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const puppeteer = await loadPuppeteer()
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  // 大型 Markdown 编辑页的 evaluate 偶尔会超过默认 180s 的 CDP 上限
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
})

const pageErrors = []
const consoleErrs = []
const dialogs = []
const watch = (page, tag) => {
  page.on('console', (m) => { if (m.type() === 'error') consoleErrs.push(`[${tag}] ${m.text().slice(0, 200)}`) })
  page.on('pageerror', (e) => pageErrors.push(`[${tag}] ${String(e).slice(0, 240)}`))
  // 编辑态有 beforeunload 守卫：不接住它，page.goto 会被对话框卡住直到超时
  page.on('dialog', (d) => { dialogs.push(`[${tag}] ${d.type()}: ${d.message()}`); d.accept().catch(() => {}) })
}

const page = await browser.newPage()
watch(page, '1440')
page.setDefaultTimeout(60000)
await page.setViewport({ width: 1440, height: 900 })

// ---------- 0. 登录 + 账号身份 ----------
await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 90000 })
if ((await page.url()).includes('/login')) {
  await page.type('input[type="password"]', ROOT_KEY)
  await page.evaluate(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('进入花园'))?.click())
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 60000 })
}
const me = await page.evaluate(async () => (await fetch('/api/auth/me')).json())
const OWNER = me.id
log('0 已登录并拿到真实账号', typeof OWNER === 'string' && !!me.label, `label=${me.label}`)

// 偏好写入：Cookie（SSR 首帧依据）+ localStorage 镜像（客户端一致性依据）
const setPrefs = (page, { style, skin = 'dawn', theme = 'dark' }) => page.evaluate(({ owner, style, skin, theme }) => {
  localStorage.setItem(`garden-ui-style:${owner}`, style)
  // garden-app-version 是旧两档轴的兼容投影：三档新版都写 'v2'，只有 classic 写 'v1'。
  localStorage.setItem('garden-app-version', style === 'classic' ? 'v1' : 'v2')
  localStorage.setItem('garden-skin', skin)
  localStorage.setItem('theme', theme)
  document.cookie = `garden-ui-style=${encodeURIComponent(owner)}~${style}; path=/; max-age=31536000; samesite=lax`
}, { owner: OWNER, style, skin, theme })

const SHELL_OF = { classic: 'v1', 'v2-minimal': 'minimal', 'v2-editorial': 'editorial', 'v2-workbench': 'workbench' }
const shellOf = (style) => SHELL_OF[style] || 'v1'
const appOf = (style) => (style === 'classic' ? 'v1' : 'v2')
const ALL_STYLES = ['classic', 'v2-minimal', 'v2-editorial', 'v2-workbench']
const ALL_SKINS = ['dawn', 'aurora']
const ALL_THEMES = ['light', 'dark']

// 清掉本地草稿（garden:draft:*）。详情页的非编辑态断言依赖它：
// 只要库里还留着草稿，页面一挂载就会自动恢复成编辑态，动作按钮随之换成「取消/保存」。
const clearDrafts = (page) => page.evaluate(() => {
  const keys = Object.keys(localStorage).filter((k) => k.startsWith('garden:draft'))
  keys.forEach((k) => localStorage.removeItem(k))
  return keys.length
})

const openStyle = async (page, url, prefs) => {
  await setPrefs(page, prefs)
  // 不用 networkidle2：vault watcher/SSE 会让「网络空闲」永远不成立
  const response = await page.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  const html = await response.text()
  await page.waitForFunction(({ style, shell }) => (
    document.documentElement.dataset.style === style && !!document.querySelector(`[data-shell="${shell}"]`)
  ), { timeout: 25000 }, { style: prefs.style, shell: shellOf(prefs.style) })
  return html
}

// ---------- 1. 首屏不闪：SSR 直接吐目标风格（无 Classic 兜底帧）----------
for (const style of ALL_STYLES) {
  const html = await openStyle(page, '/notes?sort=updated', { style })
  const ssrStyle = html.match(/<html[^>]*data-style="([^"]+)"/)?.[1] ?? null
  const live = await page.evaluate(() => ({
    style: document.documentElement.dataset.style,
    app: document.documentElement.dataset.app,
    shell: document.querySelector('[data-shell]')?.getAttribute('data-shell'),
    rows: document.querySelectorAll('a[href^="/notes/"]').length,
    overflow: document.documentElement.scrollWidth > innerWidth
  }))
  log(`1 首屏即 ${style}（SSR 命中，无闪切）`, ssrStyle === style && live.app === appOf(style) && live.shell === shellOf(style),
    `ssr=${ssrStyle} live=${live.style}/${live.app}/${live.shell} rows=${live.rows}`)
  log(`2 ${style} 桌面无横向溢出`, live.overflow === false, `overflow=${live.overflow}`)
}

// ---------- 2. 顶栏账号：真实 label + 首字头像（方案 A）----------
// 上一步的四风格循环最后停在 C，这里显式回到 A 再取账号区（A 的头像元素是 .minimal-avatar）
await openStyle(page, '/notes?sort=updated', { style: 'v2-minimal' })
const account = await page.evaluate(() => ({
  label: document.querySelector('[data-account-label]')?.textContent?.trim() ?? null,
  avatar: document.querySelector('.minimal-avatar')?.textContent?.trim() ?? null
}))
log('3 方案 A 顶栏显示账号 label + 首字头像',
  account.label === me.label && !!account.avatar && me.label.startsWith(account.avatar),
  `label=${account.label} avatar=${account.avatar}`)

// ---------- 3. 风格轴 × 皮肤轴正交 ----------
for (const [style, skin] of [['classic', 'dawn'], ['classic', 'aurora'], ['v2-minimal', 'dawn'], ['v2-minimal', 'aurora']]) {
  await openStyle(page, '/notes', { style, skin })
  await sleep(300)
  const state = await page.evaluate(() => ({
    style: document.documentElement.dataset.style,
    app: document.documentElement.dataset.app,
    skin: document.documentElement.dataset.skin,
    shell: document.querySelector('[data-shell]')?.getAttribute('data-shell')
  }))
  log(`4 组合 ${style}+${skin}`, state.style === style && state.app === appOf(style) && state.skin === skin && state.shell === shellOf(style),
    JSON.stringify(state))
}

// ---------- 4. 一键切换的连续性（Classic → A → Classic）----------
await openStyle(page, '/notes', { style: 'classic' })
await sleep(600)
const scrollRoot = '[data-shell="v1"] main[data-scroll-root]'
await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.scrollTop = 360 }, scrollRoot)
await sleep(200)
await page.evaluate(() => { window.__switchSentinel = 'alive' })
const before = await page.evaluate((sel) => ({
  path: location.pathname,
  top: document.querySelector(sel)?.scrollTop ?? -1,
  hist: history.length
}), scrollRoot)

await page.evaluate(() => document.querySelector('[data-app-toggle]')?.click())
await page.waitForFunction(() => document.documentElement.dataset.app === 'v2', { timeout: 20000 })
await sleep(500)
const afterA = await page.evaluate(() => ({
  path: location.pathname,
  top: document.querySelector('[data-shell="minimal"] main[data-scroll-root]')?.scrollTop ?? -1,
  hist: history.length,
  sentinel: window.__switchSentinel ?? null,
  shell: document.querySelector('[data-shell]')?.getAttribute('data-shell')
}))
log('5 切到 A：路由不变', afterA.path === before.path, `${before.path} → ${afterA.path}`)
log('6 切到 A：未整页重载（哨兵存活）', afterA.sentinel === 'alive')
log('7 切到 A：history 长度不变', afterA.hist === before.hist, `${before.hist} → ${afterA.hist}`)
log('8 切到 A：滚动位置保持（±60）', Math.abs(afterA.top - before.top) <= 60, `${before.top} → ${afterA.top}`)
log('9 切到 A：新骨架在场', afterA.shell === 'minimal', `shell=${afterA.shell}`)

await page.evaluate(() => document.querySelector('[data-style-option="classic"]')?.click())
await page.waitForFunction(() => document.documentElement.dataset.app === 'v1', { timeout: 20000 })
await sleep(500)
const backV1 = await page.evaluate((sel) => ({
  path: location.pathname,
  top: document.querySelector(sel)?.scrollTop ?? -1,
  sentinel: window.__switchSentinel ?? null,
  shell: document.querySelector('[data-shell]')?.getAttribute('data-shell')
}), scrollRoot)
log('10 切回 Classic：路由/哨兵/骨架', backV1.path === before.path && backV1.sentinel === 'alive' && backV1.shell === 'v1', JSON.stringify(backV1))
log('11 切回 Classic：滚动位置保持（±60）', Math.abs(backV1.top - before.top) <= 60, `${before.top} → ${backV1.top}`)

// ---------- 5. 隐藏的 A 列表不能再吞键盘 ----------
const cdp = await page.createCDPSession()
const keydownCount = async () => (await cdp.send('Runtime.evaluate', {
  expression: '(getEventListeners(window).keydown||[]).length',
  includeCommandLineAPI: true,
  returnByValue: true
})).result.value
await openStyle(page, '/notes?sort=updated', { style: 'v2-minimal' })
// A 列表的键盘监听是组件挂载后才挂上的：生产（真实 RTT + 2106 篇库）400ms 常来不及，
// 先等行渲染出来再计数，最多重试 3 轮，避免把「还没挂」误判成「已解绑」。
let aKeydown = 0
for (let i = 0; i < 3 && aKeydown === 0; i++) {
  await page.waitForFunction(() => document.querySelectorAll('[data-v2-row]').length > 0, { timeout: 30000 }).catch(() => {})
  await sleep(600)
  aKeydown = await keydownCount()
}
await openStyle(page, '/notes?sort=updated', { style: 'classic' })
await sleep(800)
const classicKeydown = await keydownCount()
const hiddenRows = await page.evaluate(() => ({
  inDom: document.querySelectorAll('[data-v2-row]').length,
  visible: Array.from(document.querySelectorAll('[data-v2-row]')).some((el) => el.offsetParent !== null)
}))
const beforeKey = await page.evaluate((sel) => ({ top: document.querySelector(sel)?.scrollTop ?? 0, url: location.href }), scrollRoot)
await page.keyboard.press('j')
await page.keyboard.press('ArrowDown')
await sleep(300)
const afterKey = await page.evaluate((sel) => ({ top: document.querySelector(sel)?.scrollTop ?? 0, url: location.href }), scrollRoot)
log('12 Classic 下 A 列表的键盘监听已解绑', classicKeydown < aKeydown, `A=${aKeydown} → Classic=${classicKeydown}`)
log('13 Classic 下按 j/↓ 不被隐藏列表吞掉', afterKey.url === beforeKey.url && afterKey.top === beforeKey.top,
  `rowsInDom=${hiddenRows.inDom} visible=${hiddenRows.visible} top=${beforeKey.top}→${afterKey.top}`)

// ---------- 6. 未保存草稿跨风格存活 ----------
const noteHref = await page.evaluate(async () => {
  try {
    const json = await (await fetch('/api/notes?pageSize=1')).json()
    const slug = json?.notes?.[0]?.slug
    return slug ? '/notes/' + slug.split('/').map(encodeURIComponent).join('/') : null
  } catch { return null }
})
if (!noteHref) {
  log('14 打开一篇笔记用于草稿验证', false, '接口没有返回笔记')
} else {
  await openStyle(page, noteHref, { style: 'classic' })
  await sleep(500)
  // 生产（真实 RTT + 大库）下详情页首帧更慢：先等正文/编辑框出现，再最多 10 次 × 500ms 重试「编辑」
  await page.waitForFunction(() => !!document.querySelector('[data-shell="v1"] [data-article-body], [data-shell="v1"] article, [data-shell="v1"] textarea'), { timeout: 40000 }).catch(() => {})
  let entered = false
  for (let i = 0; i < 10 && !entered; i++) {
    entered = await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === '编辑')
      if (!b) return false
      b.click()
      return true
    })
    if (!entered) await sleep(500)
  }
  await page.waitForFunction(() => !!document.querySelector('textarea'), { timeout: 20000 }).catch(() => {})
  log('14 进入编辑态（Classic）', entered && (await page.evaluate(() => !!document.querySelector('textarea'))))

  const marker = `方案A草稿哨兵-${Date.now()}`
  // 直接改 value 不触发 v-model，必须补 input 事件；比逐键输入稳定得多
  const inserted = await page.evaluate((marker) => {
    const ta = document.querySelector('textarea')
    if (!ta) return false
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(ta, ta.value + '\n' + marker)
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    return ta.value.includes(marker)
  }, marker)
  await sleep(1200) // 超过 DEBOUNCE_MS=800，确保草稿落盘

  await page.evaluate(() => document.querySelector('[data-app-toggle]')?.click())
  await page.waitForFunction(() => document.documentElement.dataset.style === 'v2-minimal', { timeout: 20000 })
  await sleep(1200)
  const afterDraft = await page.evaluate((marker) => {
    const ta = document.querySelector('textarea')
    return {
      url: location.href,
      style: document.documentElement.dataset.style,
      hasTextarea: !!ta,
      keepsMarker: (ta?.value || '').includes(marker),
      len: ta?.value.length ?? 0,
      bodyText: document.body.innerText.trim().length,
      drafts: Object.keys(localStorage).filter((k) => k.startsWith('garden:draft'))
    }
  }, marker)
  log('15 切到 A 后编辑内容仍在（草稿恢复为编辑态）', inserted && afterDraft.keepsMarker && afterDraft.hasTextarea,
    `inserted=${inserted} keeps=${afterDraft.keepsMarker} len=${afterDraft.len}`)
  log('16 切到 A 后页面不空白、URL 不变', afterDraft.bodyText > 100 && afterDraft.url.includes(noteHref.split('/').pop()),
    `bodyText=${afterDraft.bodyText} url=${afterDraft.url.split('/').slice(-1)[0]}`)
  log('17 草稿按账号落盘（garden:draft:*:userId）', afterDraft.drafts.some((k) => k.endsWith(`:${OWNER}`)), `${afterDraft.drafts.length} 条`)

  // 收尾：丢弃恢复的草稿，别把哨兵留在库里
  const discarded = await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === '丢弃')
    if (b) { b.click(); return true }
    return false
  })
  await sleep(400)
  await page.evaluate(() => { Object.keys(localStorage).filter((k) => k.startsWith('garden:draft')).forEach((k) => localStorage.removeItem(k)) })
  log('18 丢弃恢复的草稿（收尾干净）', discarded, discarded ? 'clicked' : 'no-banner')

  // 退出编辑态，避免后续导航被 beforeunload 守卫拦下。
  // 点过「丢弃」后编辑器可能已经自己退出编辑态（textarea 消失），此时没有「取消」按钮是正常的。
  const exited = await page.evaluate(() => {
    if (!document.querySelector('textarea')) return 'already-out'
    const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.trim() === '取消')
    if (b) { b.click(); return 'clicked' }
    return null
  })
  await page.waitForFunction(() => !document.querySelector('textarea'), { timeout: 15000 }).catch(() => {})
  const outOfEdit = await page.evaluate(() => !document.querySelector('textarea'))
  log('18b 退出编辑态（取消）', outOfEdit, exited ?? 'no-cancel')
}

// ---------- 7. reduce 下切换不残留过渡类 ----------
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
await openStyle(page, '/notes', { style: 'v2-minimal' })
await sleep(500)
await page.evaluate(() => document.querySelector('[data-style-option="classic"]')?.click())
await page.waitForFunction(() => document.documentElement.dataset.app === 'v1', { timeout: 20000 })
await sleep(700)
const leftover = await page.evaluate(() => ({
  switching: document.documentElement.classList.contains('theme-switching'),
  vt: document.documentElement.classList.contains('skin-vt')
}))
log('19 reduce 下切换后无过渡类残留', !leftover.switching && !leftover.vt, JSON.stringify(leftover))
await page.emulateMediaFeatures([])

// ---------- 8. 窄屏账户面板：dialog 语义 + 焦点归位 + 外部关闭 ----------
// 独立页面在 390 加载：resize 已渲染页面会拿到不完整的 matchMedia 状态
const narrow = await browser.newPage()
watch(narrow, '390')
narrow.setDefaultTimeout(60000)
await narrow.setViewport({ width: 390, height: 844 })
await narrow.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 90000 })
if ((await narrow.url()).includes('/login')) {
  await narrow.type('input[type="password"]', ROOT_KEY)
  await narrow.evaluate(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('进入花园'))?.click())
  await narrow.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 60000 })
}
await openStyle(narrow, '/notes?sort=updated', { style: 'v2-minimal' })
await sleep(500)
await narrow.evaluate(() => document.querySelector('button[aria-label="账户菜单"]')?.click())
await narrow.waitForFunction(() => !!document.querySelector('[role="dialog"][aria-label="账户设置"]'), { timeout: 12000 })
const dialogState = await narrow.evaluate(() => {
  const trigger = document.querySelector('button[aria-label="账户菜单"]')
  const panel = document.querySelector('[role="dialog"][aria-label="账户设置"]')
  return {
    width: innerWidth,
    haspopup: trigger?.getAttribute('aria-haspopup'),
    expanded: trigger?.getAttribute('aria-expanded'),
    panelRole: panel?.getAttribute('role'),
    nestedMenuItems: panel?.querySelectorAll('[role="menuitem"]').length ?? -1,
    nestedRadioGroups: panel?.querySelectorAll('[role="radiogroup"]').length ?? -1,
    overflow: document.documentElement.scrollWidth > innerWidth
  }
})
await narrow.keyboard.press('Escape')
await sleep(300)
const escaped = await narrow.evaluate(() => ({
  open: !!document.querySelector('[role="dialog"][aria-label="账户设置"]'),
  focusOnTrigger: document.activeElement === document.querySelector('button[aria-label="账户菜单"]'),
  expanded: document.querySelector('button[aria-label="账户菜单"]')?.getAttribute('aria-expanded')
}))
await narrow.evaluate(() => document.querySelector('button[aria-label="账户菜单"]')?.click())
await sleep(250)
await narrow.mouse.click(195, 780)
await sleep(300)
const outsideClosed = await narrow.evaluate(() => !document.querySelector('[role="dialog"][aria-label="账户设置"]'))
log('20 窄屏账户面板是 dialog（无嵌套 menuitem）',
  dialogState.haspopup === 'dialog' && dialogState.panelRole === 'dialog' && dialogState.expanded === 'true' && dialogState.nestedMenuItems === 0,
  JSON.stringify(dialogState))
log('21 Escape 关闭并把焦点还给触发器', !escaped.open && escaped.focusOnTrigger && escaped.expanded === 'false', JSON.stringify(escaped))
log('22 点击外部关闭', outsideClosed, `closed=${outsideClosed}`)
log('23 窄屏无横向溢出', dialogState.overflow === false, `overflow=${dialogState.overflow}`)
await narrow.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
await narrow.screenshot({ path: resolve(OUT, 'v2-minimal-dawn-dark-mobile.png') })

// 24b：A 详情页的动作不再走顶栏 Teleport（Classic 才用），而是列内文档工具条。
// 这条守住两件事：①窄屏下动作按钮真实可见（此前手机上「目录/编辑/更多」整批消失）；
// ②骨架顶栏的 #shell-header-actions 锚点仍在（Classic 详情页 Teleport 依赖它，
//   缺锚点会抛 TypeError: Cannot read properties of null (reading 'parentNode')）。
let narrowSlot = { has: false, buttons: 0, visible: false, anchor: false }
if (noteHref) {
  await openStyle(narrow, noteHref, { style: 'v2-minimal' })
  await clearDrafts(narrow)
  await openStyle(narrow, noteHref, { style: 'v2-minimal' })
  await sleep(700)
  narrowSlot = await narrow.evaluate(() => {
    const bar = document.querySelector('[data-v2-detail]')
    const btns = bar ? Array.from(bar.querySelectorAll('button')) : []
    const visible = btns.filter((b) => b.offsetParent !== null)
    return {
      has: !!bar,
      buttons: visible.length,
      labels: visible.map((b) => b.getAttribute('aria-label') || b.textContent.trim()).slice(0, 4),
      visible: visible.length > 0,
      anchor: !!document.querySelector('#shell-header-actions')
    }
  })
}
log('24b A 窄屏详情页动作条在位（列内，≥2 个可见按钮）',
  narrowSlot.has && narrowSlot.buttons >= 2 && narrowSlot.visible && narrowSlot.anchor, JSON.stringify(narrowSlot))

// 24c/24d/24e：A 详情页在 390 下的列宽、动作齐备、目录抽屉
let narrowDetail = { overflow: true, measureW: -1, dupHeaderBtns: -1, hasEdit: false, hasOutline: false }
if (noteHref) {
  narrowDetail = await narrow.evaluate(() => {
    const m = document.querySelector('[data-v2-measure]')
    const r = m?.getBoundingClientRect()
    return {
      width: innerWidth,
      overflow: document.documentElement.scrollWidth > innerWidth,
      measureW: r ? Math.round(r.width) : -1,
      left: r ? Math.round(r.left) : -1,
      right: r ? Math.round(r.right) : -1,
      hasEdit: !!document.querySelector('[data-v2-edit]'),
      hasOutline: !!document.querySelector('[data-v2-outline]'),
      dupHeaderBtns: document.querySelectorAll('#shell-header-actions button').length,
      railToc: document.querySelectorAll('[data-toc-nav]').length
    }
  })
  await narrow.evaluate(() => document.querySelector('[data-v2-outline]')?.click())
  await sleep(500)
  narrowDetail.drawer = await narrow.evaluate(() => {
    const nav = document.querySelector('[data-toc-nav]')
    const r = nav?.getBoundingClientRect()
    // 目录项是 <button>（滚动到标题用 scrollIntoView，不用 hash 跳转），
    // 服务端 SSR 渲染时锚点会让整页重载，所以按条目数判定。
    return { present: !!nav, visible: !!r && r.height > 0, items: nav ? nav.querySelectorAll('button').length : 0 }
  })
  await narrow.keyboard.press('Escape')
  await sleep(250)
}
log('24c A 窄屏详情页无横向溢出、单列满宽',
  narrowDetail.overflow === false && narrowDetail.measureW > 0 && narrowDetail.measureW <= narrowDetail.width,
  `w=${narrowDetail.width} measure=${narrowDetail.measureW} overflow=${narrowDetail.overflow}`)
log('24d A 窄屏详情页目录/编辑动作齐备且顶栏槽不重复',
  narrowDetail.hasEdit && narrowDetail.hasOutline && narrowDetail.dupHeaderBtns === 0,
  `edit=${narrowDetail.hasEdit} outline=${narrowDetail.hasOutline} dupHeaderBtns=${narrowDetail.dupHeaderBtns}`)
log('24e A 窄屏目录抽屉可打开且含大纲条目',
  !!narrowDetail.drawer?.present && !!narrowDetail.drawer?.visible && (narrowDetail.drawer?.items ?? 0) > 0,
  JSON.stringify(narrowDetail.drawer ?? null))
await narrow.close()

// ---------- 9. 截图：同色同页对照（Classic vs A）+ 组合矩阵 ----------
// 截图前把浮层收干净：账户下拉/搜索面板留在画面里会污染对比图的「静止态」观感。
// 截图前把浮层收干净：账户下拉/搜索面板留在画面里会污染对比图的「静止态」观感。
// 判据用触发键的 aria-expanded——直接数 [data-style-option] 会被 md:hidden 的隐藏项骗到。
const menuOpen = () =>
  page.evaluate(() => document.querySelector('button[aria-label="账户菜单"]')?.getAttribute('aria-expanded') === 'true'
    || !!document.querySelector('[data-omnibar-panel]'))
const quiet = async () => {
  for (let i = 0; i < 4; i += 1) {
    if (!(await menuOpen())) break
    await page.keyboard.press('Escape').catch(() => {})
    await sleep(150)
    if (await menuOpen()) {
      await page.evaluate(() => {
        const btn = document.querySelector('button[aria-label="账户菜单"]')
        if (btn instanceof HTMLElement && btn.getAttribute('aria-expanded') === 'true') btn.click()
      })
      await sleep(180)
    }
  }
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await sleep(120)
}
const shot = async (name) => { await quiet(); await page.screenshot({ path: resolve(OUT, `${name}.png`) }) }
await openStyle(page, '/notes?sort=updated', { style: 'classic', skin: 'dawn', theme: 'dark' })
await sleep(700)
await shot('classic-dawn-dark-notes')
await openStyle(page, '/notes?sort=updated', { style: 'v2-minimal', skin: 'dawn', theme: 'dark' })
await sleep(700)
await shot('v2-minimal-dawn-dark-notes')
await openStyle(page, '/notes?sort=updated', { style: 'classic', skin: 'aurora', theme: 'light' })
await sleep(700)
await shot('classic-aurora-light-notes')
await openStyle(page, '/notes?sort=updated', { style: 'v2-minimal', skin: 'aurora', light: true, theme: 'light' })
await sleep(700)
await shot('v2-minimal-aurora-light-notes')
log('24 截图已写入', true, OUT)

// ---------- 9b. 详情页：A 单一居中阅读列 vs Classic 双栏（同色同篇）----------
let detailA = null
let detailC = null
if (noteHref) {
  await openStyle(page, noteHref, { style: 'v2-minimal', skin: 'dawn', theme: 'dark' })
  await clearDrafts(page)
  await openStyle(page, noteHref, { style: 'v2-minimal', skin: 'dawn', theme: 'dark' })
  await sleep(900)
  detailA = await page.evaluate(() => {
    const m = document.querySelector('[data-v2-measure]')
    const r = m?.getBoundingClientRect()
    const body = document.querySelector('[data-v2-detail]')
    return {
      width: innerWidth,
      measureW: r ? Math.round(r.width) : -1,
      left: r ? Math.round(r.left) : -1,
      right: r ? Math.round(r.right) : -1,
      // 居中口径：相对**主区**（main[data-scroll-root]）居中 —— A 的目录树常驻在左侧，
      // 视口中心从来不是阅读列的中心，按视口量会把正确布局判成假失败。
      centered: (() => {
        const mr = document.querySelector('[data-scroll-root]')?.getBoundingClientRect()
        if (!r || !mr) return false
        return Math.abs((r.left + r.right) / 2 - (mr.left + mr.right) / 2) <= 8
      })(),
      overflow: document.documentElement.scrollWidth > innerWidth,
      railToc: document.querySelectorAll('[data-toc-nav]').length,
      stickyBar: !!document.querySelector('.v2-doc-bar'),
      editBtn: !!document.querySelector('[data-v2-edit]'),
      headerDup: document.querySelectorAll('#shell-header-actions button').length,
      articleBody: !!document.querySelector('[data-article-body]'),
      bodyLeft: body ? Math.round(body.getBoundingClientRect().left) : -1
    }
  })
  await shot('v2-minimal-dawn-dark-note')

  await openStyle(page, noteHref, { style: 'classic', skin: 'dawn', theme: 'dark' })
  await sleep(900)
  detailC = await page.evaluate(() => {
    const nav = document.querySelector('[data-toc-nav]')
    const r = nav?.getBoundingClientRect()
    const grid = document.querySelector('[data-shell="v1"] main .grid')
    return {
      width: innerWidth,
      railToc: document.querySelectorAll('[data-toc-nav]').length,
      railVisible: !!r && r.height > 0 && r.left > innerWidth / 2,
      overflow: document.documentElement.scrollWidth > innerWidth,
      articleBody: !!document.querySelector('[data-article-body]'),
      gridCols: grid ? getComputedStyle(grid).gridTemplateColumns : null
    }
  })
  await shot('classic-dawn-dark-note')
}
log('27 A 详情页为单一居中阅读列（680–780，桌面）',
  !!detailA && detailA.measureW >= 680 && detailA.measureW <= 780 && detailA.centered && detailA.overflow === false && detailA.articleBody,
  detailA ? `w=${detailA.measureW} left=${detailA.left} right=${detailA.right} centered=${detailA.centered}` : 'no-note')
log('28 A 详情页无右侧常驻大纲栏（大纲按需抽屉），动作在列内',
  !!detailA && detailA.railToc === 0 && detailA.stickyBar && detailA.editBtn && detailA.headerDup === 0,
  detailA ? `railToc=${detailA.railToc} bar=${detailA.stickyBar} edit=${detailA.editBtn} headerDup=${detailA.headerDup}` : 'no-note')
log('29 Classic 详情页仍是双栏 + 右侧常驻大纲（零回归）',
  !!detailC && detailC.railVisible && detailC.railToc > 0 && detailC.articleBody && detailC.overflow === false,
  detailC ? `railToc=${detailC.railToc} railVisible=${detailC.railVisible} grid=${detailC.gridCols}` : 'no-note')

// 并排对照图：同一篇、同一皮肤与明暗，左 Classic / 右 A
if (detailA && detailC) {
  const side = await browser.newPage()
  const b64 = (name) => readFileSync(resolve(OUT, `${name}.png`)).toString('base64')
  await side.setViewport({ width: 1488, height: 940 })
  await side.setContent(`<!doctype html><html><body style="margin:0;background:#07090c;font:600 13px/1.5 system-ui,-apple-system,sans-serif;color:#c9d1d9">
  <div style="display:flex;gap:8px;padding:8px">
    <figure style="margin:0;flex:1;min-width:0">
      <figcaption style="padding:4px 2px">Classic · v1 · dawn · dark</figcaption>
      <img style="width:100%;display:block;border-radius:6px" src="data:image/png;base64,${b64('classic-dawn-dark-note')}">
    </figure>
    <figure style="margin:0;flex:1;min-width:0">
      <figcaption style="padding:4px 2px">方案 A · v2-minimal · dawn · dark</figcaption>
      <img style="width:100%;display:block;border-radius:6px" src="data:image/png;base64,${b64('v2-minimal-dawn-dark-note')}">
    </figure>
  </div></body></html>`, { waitUntil: 'load' })
  await sleep(400)
  await side.screenshot({ path: resolve(OUT, 'note-classic-vs-minimal-dawn-dark.png') })
  await side.close()
  log('30 详情页并排对照图已生成', true, 'note-classic-vs-minimal-dawn-dark.png')
} else {
  log('30 详情页并排对照图已生成', false, '缺少同篇截图')
}

// ---------- 10. 方案 B（v2-editorial）：单一阅读轴 + 覆盖式抽屉 + 滚动顶栏边线 ----------
let edDetail = null
let edDrawer = null
if (noteHref) {
  await openStyle(page, noteHref, { style: 'v2-editorial', skin: 'dawn', theme: 'dark' })
  await clearDrafts(page)
  await openStyle(page, noteHref, { style: 'v2-editorial', skin: 'dawn', theme: 'dark' })
  await sleep(900)
  edDetail = await page.evaluate(() => {
    const col = document.querySelector('.ed-column')
    const r = col?.getBoundingClientRect()
    const mast = document.querySelector('[data-ed-masthead]')
    const head = document.querySelector('.ed-head')
    const paper = document.querySelector('.ed-paper')
    const text = document.body.innerText
    return {
      width: innerWidth,
      colW: r ? Math.round(r.width) : -1,
      hasMasthead: !!mast,
      hasDate: !!document.querySelector('[data-ed-date]'),
      hasOutline: !!document.querySelector('[data-ed-outline]'),
      hasEdit: !!document.querySelector('[data-ed-edit]'),
      paperRadius: paper ? getComputedStyle(paper).borderTopLeftRadius : null,
      // 署名策略：库里没有权威作者字段，任何一版都不许出现「未记录」占位
      noPlaceholder: !text.includes('未记录'),
      overflow: document.documentElement.scrollWidth > innerWidth,
      headBorder: head ? getComputedStyle(head).borderBottomColor : null,
      headScrolled: head ? head.classList.contains('is-scrolled') : null,
      searchInHeader: !!document.querySelector('[data-ed-search]'),
      // B 的顶栏不许有常驻中央搜索框（OmniBar 只在按需浮层里）
      omnibarAlways: !!document.querySelector('main [data-omnibar-input]')
    }
  })
  await shot('v2-editorial-dawn-dark-note')

  // 覆盖式抽屉：打开前后正文列宽必须一模一样（抽屉覆盖，不挤压阅读轴）
  await page.evaluate(() => document.querySelector('[data-ed-drawer]')?.click())
  await sleep(520)
  edDrawer = await page.evaluate(() => {
    const col = document.querySelector('.ed-column')
    const panel = document.querySelector('[data-ed-drawer-panel]')
    const pr = panel?.getBoundingClientRect()
    return {
      colW: col ? Math.round(col.getBoundingClientRect().width) : -1,
      open: !!panel && panel.classList.contains('is-open'),
      panelW: pr ? Math.round(pr.width) : -1,
      panelLeft: pr ? Math.round(pr.left) : -1,
      overlay: panel ? getComputedStyle(panel).position : null,
      hasTree: !!panel?.querySelector('[data-tree], nav, ul')
    }
  })
  await page.keyboard.press('Escape')
  await sleep(320)
  edDrawer.closedByEsc = await page.evaluate(() => {
    const panel = document.querySelector('[data-ed-drawer-panel]')
    return !!panel && !panel.classList.contains('is-open')
  })

  // 滚动后顶栏才显边线
  await page.evaluate(() => {
    const s = document.querySelector('main[data-scroll-root]')
    if (s) s.scrollTop = 800
  })
  await sleep(500)
  edDetail.scrolledBorder = await page.evaluate(() => {
    const head = document.querySelector('.ed-head')
    return { border: head ? getComputedStyle(head).borderBottomColor : null, cls: head?.className ?? null }
  })
  await page.evaluate(() => {
    const s = document.querySelector('main[data-scroll-root]')
    if (s) s.scrollTop = 0
  })
  await sleep(300)
}
log('31 B 详情页：单一阅读轴（≈736）+ 篇头/元信息/正文，无「未记录」占位',
  !!edDetail && edDetail.colW >= 700 && edDetail.colW <= 780 && edDetail.hasMasthead && edDetail.hasDate &&
  edDetail.hasOutline && edDetail.hasEdit && edDetail.noPlaceholder && edDetail.overflow === false,
  edDetail ? `col=${edDetail.colW} date=${edDetail.hasDate} outline=${edDetail.hasOutline} placeholder=${!edDetail.noPlaceholder}` : 'no-note')
log('32 B 覆盖式抽屉：打开不挤压正文列宽（宽度不变 + fixed 覆盖 + Esc 关闭）',
  !!edDetail && !!edDrawer && edDrawer.colW === edDetail.colW && edDrawer.open && edDrawer.overlay === 'fixed' &&
  edDrawer.panelLeft === 0 && edDrawer.closedByEsc,
  edDrawer ? `colBefore=${edDetail?.colW} colAfter=${edDrawer.colW} panel=${edDrawer.panelW}@${edDrawer.panelLeft} ${edDrawer.overlay} esc=${edDrawer.closedByEsc}` : 'no-note')
log('33 B 顶栏静止透明、滚动后渐显底边线；搜索是图标触发器（无中央常驻搜索框）',
  !!edDetail && edDetail.headScrolled === false && /rgba\(0, 0, 0, 0\)|transparent|color\(srgb 0 0 0 \/ 0\)/.test(String(edDetail.headBorder)) &&
  edDetail.scrolledBorder?.cls?.includes('is-scrolled') === true &&
  !/rgba\(0, 0, 0, 0\)|transparent/.test(String(edDetail.scrolledBorder?.border)) &&
  edDetail.searchInHeader && edDetail.omnibarAlways === false,
  edDetail ? `static=${edDetail.headBorder} scrolled=${edDetail.scrolledBorder?.border}` : 'no-note')

// ---------- 10b. 方案 B 列表：时间分段杂志目录感 ----------
await openStyle(page, '/notes?sort=updated', { style: 'v2-editorial', skin: 'dawn', theme: 'dark' })
await sleep(800)
const edList = await page.evaluate(() => {
  const groups = Array.from(document.querySelectorAll('[data-ed-group]')).map((el) => el.getAttribute('data-ed-group'))
  const rows = document.querySelectorAll('[data-ed-row]')
  const first = rows[0]
  const title = first?.querySelector('h2, h3, [class*="ed-title"]')
  return {
    groups,
    rows: rows.length,
    checkboxes: document.querySelectorAll('[data-ed-list] input[type="checkbox"]').length,
    filterBoxes: document.querySelectorAll('[data-v2-filter], [data-ed-list] input[type="search"]').length,
    titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
    rowH: first ? Math.round(first.getBoundingClientRect().height) : 0,
    overflow: document.documentElement.scrollWidth > innerWidth
  }
})
await shot('v2-editorial-dawn-dark-notes')
log('34 B 列表：时间分段 + 宽标题卡片行（无勾选框、无重复搜索框）',
  edList.groups.length >= 1 && edList.rows > 0 && edList.checkboxes === 0 && edList.filterBoxes === 0 &&
  edList.titleSize >= 17 && edList.rowH >= 80 && edList.overflow === false,
  JSON.stringify(edList))

// ---------- 10c. 方案 C（v2-workbench）：三栏工作台 + 键盘连续阅览 ----------
let wb = null
if (noteHref) {
  await openStyle(page, noteHref, { style: 'v2-workbench', skin: 'dawn', theme: 'dark' })
  await clearDrafts(page)
  await openStyle(page, noteHref, { style: 'v2-workbench', skin: 'dawn', theme: 'dark' })
  await sleep(1000)
  wb = await page.evaluate(() => {
    const tree = document.querySelector('[data-wb-tree]')
    const mid = document.querySelector('[data-wb-mid]')
    const right = document.querySelector('main[data-scroll-root]')
    const active = document.querySelector('[data-wb-active="1"]')
    const ar = active?.getBoundingClientRect()
    const firstRow = document.querySelector('[data-wb-row]')
    const bar = document.querySelector('[data-wb-note-bar]')
    return {
      width: innerWidth,
      treeW: tree ? Math.round(tree.getBoundingClientRect().width) : -1,
      midW: mid ? Math.round(mid.getBoundingClientRect().width) : -1,
      rightW: right ? Math.round(right.getBoundingClientRect().width) : -1,
      rows: document.querySelectorAll('[data-wb-row]').length,
      activeFound: !!active,
      activeLeft: ar ? Math.round(ar.left) : -1,
      // 选中行用行内 .wb-row-indicator（2px 实心色块）标记，不是 border-left
      indicator: (() => {
        const dot = document.querySelector('.wb-row.is-active .wb-row-indicator')
        if (!dot) return null
        const cs = getComputedStyle(dot)
        const dr = dot.getBoundingClientRect()
        return { w: Math.round(dr.width), h: Math.round(dr.height), bg: cs.backgroundColor, opacity: cs.opacity }
      })(),
      plainIndicator: (() => {
        const dot = document.querySelector('[data-wb-row] .wb-row-indicator')
        return dot ? getComputedStyle(dot).backgroundColor : null
      })(),
      rowH: firstRow ? Math.round(firstRow.getBoundingClientRect().height) : -1,
      hasBar: !!bar,
      hasNote: !!document.querySelector('[data-wb-note]'),
      backVisible: (() => { const b = document.querySelector('[data-wb-back]'); return !!b && b.offsetParent !== null })(),
      overflow: document.documentElement.scrollWidth > innerWidth
    }
  })
  await shot('v2-workbench-dawn-dark-note')

  // 键盘连续阅览：↓ 与 j 都要换篇（换篇即右栏实时预览）
  const urlBefore = page.url()
  await page.evaluate(() => document.body.focus())
  await page.keyboard.press('ArrowDown')
  await sleep(1400)
  const urlDown = page.url()
  await page.keyboard.press('j')
  await sleep(1400)
  const urlJ = page.url()
  wb.keynav = { changedDown: urlDown !== urlBefore, changedJ: urlJ !== urlDown }

  // 列表单击 → 右栏即时预览（点第 3 行，不整页重载）
  const urlClick0 = page.url()
  await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-wb-row]'))
    // 跳过当前篇（键盘阅览已把它选中）：点一行不同的才算「单击预览」
    const target = rows.find((r) => r.getAttribute('data-wb-active') !== '1')
    target && target.click()
  })
  await sleep(1200)
  wb.clickPreview = { changed: page.url() !== urlClick0, url: decodeURI(page.url()).replace(BASE, '') }
  await page.evaluate(() => {
    const rows = document.querySelectorAll('[data-wb-row]')
    rows[1] && rows[1].click()
  })
  await sleep(1200)
  wb.titleAfter = await page.evaluate(() => document.querySelector('[data-wb-note] h1, [data-article-body] h1')?.textContent?.trim() ?? null)
}
log('35 C 三栏工作台：目录树 248 / 结果列表 316 / 右栏预览（与 Classic 图标栏+大树不同构）',
  !!wb && Math.abs(wb.treeW - 248) <= 12 && Math.abs(wb.midW - 316) <= 16 && wb.rightW > 500 &&
  wb.rows > 10 && wb.hasNote && wb.hasBar && wb.backVisible === false && wb.overflow === false,
  wb ? `tree=${wb.treeW} mid=${wb.midW} right=${wb.rightW} rows=${wb.rows} bar=${wb.hasBar}` : 'no-note')
log('36 C 选中行以左侧细指示条标记 + 高密度行高（4px/8px 网格）',
  !!wb && wb.activeFound && !!wb.indicator && wb.indicator.w >= 2 && wb.indicator.w <= 3 && wb.indicator.h > 8 &&
  wb.indicator.bg !== 'rgba(0, 0, 0, 0)' && wb.rowH > 0 && wb.rowH <= 44,
  wb ? `indicator=${JSON.stringify(wb.indicator)} rowH=${wb.rowH}` : 'no-note')
log('37 C 键盘连续阅览：↓ 与 j 都换篇（右栏实时预览）',
  !!wb && wb.keynav.changedDown && wb.keynav.changedJ, wb ? JSON.stringify(wb.keynav) : 'no-note')
log('38 C 列表单击即预览（URL 变化、右栏换篇）',
  !!wb && wb.clickPreview.changed && !!wb.titleAfter, wb ? JSON.stringify({ ...wb.clickPreview, title: wb.titleAfter }) : 'no-note')

// ---------- 10d. 窄屏（390）降级：B 抽屉覆盖 / C 两级导航 ----------
const narrowB = await browser.newPage()
await narrowB.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
const narrowBErrs = []
narrowB.on('pageerror', (e) => narrowBErrs.push(String(e).slice(0, 200)))
await narrowB.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 90000 })
if ((await narrowB.url()).includes('/login')) {
  await narrowB.type('input[type="password"]', ROOT_KEY)
  await narrowB.evaluate(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('进入花园'))?.click())
  await narrowB.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 60000 })
}
const shootNarrow = (pg, name) => pg.screenshot({ path: resolve(OUT, `${name}.png`) })

await openStyle(narrowB, '/notes?sort=updated', { style: 'v2-editorial', skin: 'dawn', theme: 'dark' })
await sleep(700)
const nB = await narrowB.evaluate(() => ({
  overflow: document.documentElement.scrollWidth > innerWidth,
  rows: document.querySelectorAll('[data-ed-row]').length,
  drawerOffscreen: (() => { const p = document.querySelector('[data-ed-drawer-panel]'); return p ? p.getBoundingClientRect().right <= 1 : false })()
}))
await shootNarrow(narrowB, 'v2-editorial-dawn-dark-mobile')
await narrowB.evaluate(() => document.querySelector('[data-ed-drawer]')?.click())
await sleep(520)
const nBDrawer = await narrowB.evaluate(() => {
  const p = document.querySelector('[data-ed-drawer-panel]')
  const r = p?.getBoundingClientRect()
  return { open: !!p && p.classList.contains('is-open'), left: r ? Math.round(r.left) : -1, overflow: document.documentElement.scrollWidth > innerWidth }
})
await shootNarrow(narrowB, 'v2-editorial-dawn-dark-mobile-drawer')
log('39 B 390px：无横向溢出，抽屉默认移出屏幕，展开为覆盖层（不挤压正文）',
  nB.overflow === false && nB.rows > 0 && nB.drawerOffscreen && nBDrawer.open && nBDrawer.left === 0 && nBDrawer.overflow === false,
  JSON.stringify({ ...nB, ...nBDrawer }))

let nC = null
if (noteHref) {
  await openStyle(narrowB, '/notes?sort=updated', { style: 'v2-workbench', skin: 'dawn', theme: 'dark' })
  await sleep(900)
  const listState = await narrowB.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > innerWidth,
    rows: document.querySelectorAll('[data-wb-row]').length,
    // 窄屏不许硬塞三栏：中栏列表占据整幅，目录树收进抽屉
    midW: (() => { const m = document.querySelector('[data-wb-mid]'); return m ? Math.round(m.getBoundingClientRect().width) : -1 })(),
    treeVisible: (() => { const t = document.querySelector('[data-wb-tree]'); const r = t?.getBoundingClientRect(); return !!r && r.width > 0 && r.right > 0 && r.left >= 0 && !t.classList.contains('is-drawer-hidden') })()
  }))
  await shootNarrow(narrowB, 'v2-workbench-dawn-dark-mobile')
  await openStyle(narrowB, noteHref, { style: 'v2-workbench', skin: 'dawn', theme: 'dark' })
  await clearDrafts(narrowB)
  await openStyle(narrowB, noteHref, { style: 'v2-workbench', skin: 'dawn', theme: 'dark' })
  await sleep(900)
  const detailState = await narrowB.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > innerWidth,
    backVisible: (() => { const b = document.querySelector('[data-wb-back]'); return !!b && b.offsetParent !== null })(),
    midVisible: (() => { const m = document.querySelector('[data-wb-mid]'); return !!m && m.offsetParent !== null })(),
    hasNote: !!document.querySelector('[data-wb-note]'),
    noteW: (() => { const n = document.querySelector('[data-wb-note]'); const r = n?.getBoundingClientRect(); return r ? Math.round(r.width) : -1 })()
  }))
  await shootNarrow(narrowB, 'v2-workbench-dawn-dark-mobile-note')
  await narrowB.evaluate(() => document.querySelector('[data-wb-back]')?.click())
  await sleep(900)
  const backedUrl = decodeURI(narrowB.url()).replace(BASE, '')
  nC = { ...listState, ...detailState, backedUrl }
}
log('40 C 390px：降级为「列表 → 详情」两级导航（详情有返回列表，列表不被三栏挤压）',
  !!nC && nC.overflow === false && nC.rows > 0 && nC.midW > 300 && nC.hasNote && nC.backVisible && !nC.midVisible && nC.noteW > 0 && nC.backedUrl.startsWith('/notes'),
  nC ? JSON.stringify(nC) : 'no-note')
await narrowB.close()

// ---------- 11. 4 风格 × 2 皮肤 × 2 明暗 = 16 组合 ----------
const combos = []
for (const style of ALL_STYLES) {
  for (const skin of ALL_SKINS) {
    for (const theme of ALL_THEMES) {
      const html = await openStyle(page, '/notes?sort=updated', { style, skin, theme })
      const ssrStyle = html.match(/<html[^>]*data-style="([^"]+)"/)?.[1] ?? null
      // 皮肤轴不走 SSR htmlAttrs（会与 theme 的 FOUC 脚本抢手），由 head 内联脚本在首帧前写入
      const skinBoot = /document\.documentElement\.setAttribute\(\s*['"]data-skin['"]|data-skin/.test(html)
      const live = await page.evaluate(() => ({
        style: document.documentElement.dataset.style,
        app: document.documentElement.dataset.app,
        skin: document.documentElement.dataset.skin,
        dark: document.documentElement.classList.contains('dark'),
        shell: document.querySelector('[data-shell]')?.getAttribute('data-shell'),
        rows: document.querySelectorAll('a[href^="/notes/"]').length,
        overflow: document.documentElement.scrollWidth > innerWidth
      }))
      const ok = ssrStyle === style && skinBoot && live.style === style && live.app === appOf(style) &&
        live.skin === skin && live.dark === (theme === 'dark') && live.shell === shellOf(style) &&
        live.overflow === false
      combos.push({ style, skin, theme, ok })
      log(`41.${style}.${skin}.${theme} 组合渲染 + 首屏命中 + 无横向溢出`, ok,
        `ssr=${ssrStyle} boot=${skinBoot} live=${live.style}/${live.skin}/${live.dark ? 'dark' : 'light'} shell=${live.shell} rows=${live.rows}`)
      if (style === 'v2-editorial' || style === 'v2-workbench') {
        await page.screenshot({ path: resolve(OUT, `${style}-${skin}-${theme}-notes.png`) })
      }
    }
  }
}
log('41 16 组合全通过', combos.every((c) => c.ok), `${combos.filter((c) => c.ok).length}/16`)

// ---------- 11b. 四风格热切换：不整页重载、路由/滚动/草稿保持 ----------
let hot = null
if (noteHref) {
  await openStyle(page, noteHref, { style: 'v2-workbench', skin: 'dawn', theme: 'dark' })
  await clearDrafts(page)
  await openStyle(page, noteHref, { style: 'v2-workbench', skin: 'dawn', theme: 'dark' })
  await sleep(900)
  const url0 = page.url()
  await page.evaluate(() => { window.__noReload = 'alive' })
  // 进入编辑态并写一段草稿（跨风格必须存活）
  // 生产下 hydration 比本地慢：等详情动作条挂上，再「点击 → 轮询」最多 8 轮拿到编辑框
  await page.waitForFunction(() => !!document.querySelector('[data-wb-edit]'), { timeout: 30000 }).catch(() => {})
  let editOpen = false
  for (let i = 0; i < 8 && !editOpen; i++) {
    await page.evaluate(() => document.querySelector('[data-wb-edit]')?.click())
    await sleep(700)
    editOpen = await page.evaluate(() => !!document.querySelector('[data-note-editor] textarea'))
  }
  if (!editOpen) log('42 进入编辑态（C）', false, 'textarea 未出现')
  const MARK = '【跨风格草稿·' + Date.now().toString(36) + '】'
  await page.click('[data-note-editor] textarea')
  await page.keyboard.type(MARK)
  await sleep(300)
  // 真实鼠标点击（合成 click 偶尔会被 Vue 的重渲染吞掉），并带重试
  const openStyleMenu = async () => {
    for (let i = 0; i < 3; i += 1) {
      await page.click('button[aria-label="账户菜单"]').catch(() => {})
      try {
        await page.waitForSelector('[data-style-option]', { timeout: 3000 })
        return true
      } catch {
        await sleep(250)
      }
    }
    return false
  }
  const switchTo = async (style) => {
    await openStyleMenu()
    await page.click(`[data-style-option="${style}"]`)
    await page.waitForFunction((s) => document.documentElement.dataset.style === s, { timeout: 15000 }, style)
    await sleep(700)
  }
  const read = () => page.evaluate(() => ({
    url: location.href,
    noReload: window.__noReload ?? null,
    // Classic 的详情编辑框没有 data-note-editor 包裹层，用骨架内的 textarea 兜住
    draft: (() => {
      const t = document.querySelector('[data-note-editor] textarea') || document.querySelector('[data-shell="v1"] textarea')
      return t?.value?.includes('【跨风格草稿') ?? false
    })(),
    editing: !!(document.querySelector('[data-note-editor] textarea') || document.querySelector('[data-shell="v1"] textarea')),
    shell: document.querySelector('[data-shell]')?.getAttribute('data-shell')
  }))
  const seen = []
  // 三步都从 v2 骨架的账户菜单里选（Classic 顶栏没有外观选择器，它只有 data-app-toggle）。
  for (const style of ['v2-editorial', 'v2-minimal', 'classic']) {
    await switchTo(style)
    seen.push({ style, ...(await read()) })
  }
  // Classic 顶栏的「一击切回上次使用的新版」行为
  await page.keyboard.press('Escape').catch(() => {})
  await page.click('[data-app-toggle]')
  await page.waitForFunction(() => document.documentElement.dataset.style !== 'classic', { timeout: 15000 })
  await sleep(700)
  seen.push({ style: 'toggle-back', ...(await read()) })
  // 滚动保持用长列表页验证：详情页在切换瞬间内容高度还在长，scrollTop 会被浏览器夹断，测不出真值。
  await openStyle(page, '/notes?sort=updated', { style: 'v2-editorial', skin: 'dawn', theme: 'dark' })
  await sleep(900)
  // 列表刚换骨架时内容还在长，一次性赋 scrollTop 会被夹断；重试到真正滚上去为止
  const scrolledTo = await page.evaluate(async () => {
    const s = document.querySelector('[data-shell="editorial"] main[data-scroll-root]')
    if (!s) return -1
    for (let i = 0; i < 40 && s.scrollTop < 800; i += 1) {
      s.scrollTop = 900
      await new Promise((r) => setTimeout(r, 100))
    }
    return s.scrollTop
  })
  await sleep(450)
  await switchTo('v2-minimal')
  const scrollState = {
    scrolledTo,
    restored: await page.evaluate(() => document.querySelector('[data-shell="minimal"] main[data-scroll-root]')?.scrollTop ?? -1)
  }
  hot = { url0, seen, scrollState, query: new URL(url0).search }
}
log('42 四风格热切换：不整页重载（window 标记存活）、路由/草稿保持',
  !!hot && hot.seen.every((s) => s.noReload === 'alive' && s.url === hot.url0 && s.draft && s.editing) &&
  hot.seen.map((s) => s.shell).join(',') === 'editorial,minimal,v1,minimal',
  hot ? `shells=${hot.seen.map((s) => s.shell).join(',')} drafts=${hot.seen.filter((s) => s.draft).length}/4 reload=${hot.seen.some((s) => s.noReload !== 'alive')}` : 'no-note')
log('43 热切换后滚动语义锚点保持（B 滚到 900 → 切到 A 仍停在原位附近）',
  !!hot && hot.scrollState.scrolledTo > 600 && hot.scrollState.restored > 400,
  hot ? JSON.stringify(hot.scrollState) : 'no-note')
await page.evaluate(() => {
  const keys = Object.keys(localStorage).filter((k) => k.startsWith('garden:draft'))
  keys.forEach((k) => localStorage.removeItem(k))
})

// ---------- 12. 四版并排大图（列表页 / 详情页，同 skin+theme）----------
const b64of = (name) => readFileSync(resolve(OUT, `${name}.png`)).toString('base64')
const montage = async (outName, title, items) => {
  const side = await browser.newPage()
  await side.setViewport({ width: 1960, height: 1180 })
  const cells = items.map((it) => `<figure style="margin:0;flex:1;min-width:0">
      <figcaption style="padding:4px 2px 6px">${it.label}</figcaption>
      <img style="width:100%;display:block;border-radius:6px;border:1px solid #23272e" src="data:image/png;base64,${b64of(it.file)}">
    </figure>`).join('')
  await side.setContent(`<!doctype html><html><body style="margin:0;background:#07090c;font:600 12px/1.4 system-ui,-apple-system,sans-serif;color:#c9d1d9">
  <div style="padding:10px 12px 4px;font-size:13px;letter-spacing:.02em">${title}</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:6px 12px 12px">${cells}</div></body></html>`, { waitUntil: 'load' })
  await sleep(500)
  await side.screenshot({ path: resolve(OUT, outName), fullPage: true })
  await side.close()
}
await openStyle(page, '/notes?sort=updated', { style: 'classic', skin: 'dawn', theme: 'dark' })
await sleep(700)
await shot('classic-dawn-dark-notes')
await openStyle(page, '/notes?sort=updated', { style: 'v2-minimal', skin: 'dawn', theme: 'dark' })
await sleep(700)
await shot('v2-minimal-dawn-dark-notes')
await montage('all4-notes-dawn-dark.png', '同一列表页（/notes?sort=updated）· dawn · dark · Classic / A · 极简 / B · 沉浸 / C · 工作台', [
  { label: 'Classic · v1', file: 'classic-dawn-dark-notes' },
  { label: 'A · v2-minimal', file: 'v2-minimal-dawn-dark-notes' },
  { label: 'B · v2-editorial', file: 'v2-editorial-dawn-dark-notes' },
  { label: 'C · v2-workbench（列表在中栏）', file: 'v2-workbench-dawn-dark-notes' }
])
if (noteHref) {
  await openStyle(page, noteHref, { style: 'classic', skin: 'dawn', theme: 'dark' })
  await sleep(800)
  await shot('classic-dawn-dark-note')
  await openStyle(page, noteHref, { style: 'v2-minimal', skin: 'dawn', theme: 'dark' })
  await clearDrafts(page)
  await openStyle(page, noteHref, { style: 'v2-minimal', skin: 'dawn', theme: 'dark' })
  await sleep(800)
  await shot('v2-minimal-dawn-dark-note')
  await montage('all4-note-dawn-dark.png', '同一篇详情（ORM与访问层-连接池）· dawn · dark · Classic / A / B / C（C 为三栏预览态）', [
    { label: 'Classic · v1（双右栏）', file: 'classic-dawn-dark-note' },
    { label: 'A · v2-minimal（单一 720 列）', file: 'v2-minimal-dawn-dark-note' },
    { label: 'B · v2-editorial（篇头→元信息→正文）', file: 'v2-editorial-dawn-dark-note' },
    { label: 'C · v2-workbench（三栏预览）', file: 'v2-workbench-dawn-dark-note' }
  ])
  log('44 四版并排大图已生成（列表 + 详情）', true, 'all4-notes-dawn-dark.png / all4-note-dawn-dark.png')
} else {
  log('44 四版并排大图已生成（列表 + 详情）', false, '缺少样篇')
}

// ---------- 10. 无 JS 异常 ----------
log('25 无未捕获 JS 错误', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))
log('26 无 console error', consoleErrs.length === 0, consoleErrs.slice(0, 2).join(' | '))

await browser.close()

const failed = results.filter((r) => !r.ok)
console.log(`\n[v2] ${results.length - failed.length}/${results.length} PASS`)
if (failed.length) {
  console.log('[v2] 失败项：')
  for (const f of failed) console.log(`  - ${f.id} ${f.extra}`)
  process.exit(1)
}
console.log(`[v2] 截图目录：${OUT}`)
