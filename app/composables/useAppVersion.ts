/**
 * App appearance registry —— 四套风格（Classic / A 极简 / B 沉浸 / C 工作台）。
 *
 * 三根轴彼此正交：
 *   · 风格轴 `appStyle`：classic | v2-minimal | v2-editorial | v2-workbench（本文件）
 *   · 皮肤轴 `skin`：dawn | aurora（useSkin）
 *   · 明暗轴 `theme`：light | dark（useTheme）
 *
 * `data-app` 仍是 v1|v2 二值（V1 是经典骨架，其余三套都算 V2 分支），`data-style` 才是真实的
 * 四选一 —— 这样 `app-v2.css` 里以 `html[data-app="v2"]` 为前缀的通用规则对 A/B/C 同时生效，
 * 而各骨架的差异靠 `[data-shell]` 与组件结构表达，不靠换色。
 *
 * Legacy `garden-app-version=v1|v2` 保留为兼容投影：v1 => classic，v2 => 上次用过的新版风格。
 */
export const APP_KEY = 'garden-app-version'
export const STYLE_KEY = 'garden-ui-style'
export type AppVersion = 'v1' | 'v2'
export type AppStyle = 'classic' | 'v2-minimal' | 'v2-editorial' | 'v2-workbench'
/** 骨架名：既是 `[data-shell]` 的值，也是滚动交接时的寻址键 */
export type ShellName = 'v1' | 'minimal' | 'editorial' | 'workbench'

export interface AppStyleMeta {
  style: AppStyle
  label: string
  hint: string
  shell: ShellName
}

export const APP_STYLE_META: AppStyleMeta[] = [
  { style: 'classic', label: 'Classic', hint: '经典导航与熟悉的工作区', shell: 'v1' },
  { style: 'v2-minimal', label: 'A · 极简', hint: '单列阅读 + 命令栏', shell: 'minimal' },
  { style: 'v2-editorial', label: 'B · 沉浸', hint: '杂志目录 + 覆盖抽屉', shell: 'editorial' },
  { style: 'v2-workbench', label: 'C · 工作台', hint: '三栏高密度连续阅览', shell: 'workbench' }
]

/** 旧的两项清单（Classic 顶栏的一击切换还按它取文案） */
export const APP_VERSION_META: { id: AppVersion; style: AppStyle; label: string; hint: string }[] = [
  { id: 'v1', style: 'classic', label: 'Classic', hint: '经典导航与熟悉的工作区' },
  { id: 'v2', style: 'v2-minimal', label: 'A · 极简', hint: '全宽命令栏与专注笔记列表' }
]

const STYLE_IDS: readonly string[] = APP_STYLE_META.map(item => item.style)

export const isAppStyle = (v: unknown): v is AppStyle =>
  typeof v === 'string' && STYLE_IDS.includes(v)

export function normalizeAppStyle(v: unknown): AppStyle { return isAppStyle(v) ? v : 'classic' }
export function normalizeAppVersion(v: unknown): AppVersion { return v === 'v2' ? 'v2' : 'v1' }
export function shellOf(style: AppStyle): ShellName {
  return APP_STYLE_META.find(item => item.style === style)?.shell ?? 'v1'
}
const versionOf = (style: AppStyle): AppVersion => style === 'classic' ? 'v1' : 'v2'
const ownerKey = (id: unknown) => typeof id === 'string' && id.trim() ? id.trim() : 'anon'
const encodeCookieValue = (owner: string, style: AppStyle) => `${encodeURIComponent(owner)}~${style}`
const decodeCookieValue = (raw: string | undefined, owner: string): AppStyle | null => {
  if (!raw) return null
  const [encodedOwner, candidate] = raw.split('~')
  try {
    if (decodeURIComponent(encodedOwner || '') !== owner) return null
  } catch { return null }
  return isAppStyle(candidate) ? candidate : null
}

const flushers = new Set<() => void | Promise<void>>()
let clientSyncInitialized = false
export function registerVersionFlusher(fn: () => void | Promise<void>) {
  if (import.meta.server) return () => {}
  flushers.add(fn)
  return () => { flushers.delete(fn) }
}

export const useAppVersion = () => {
  const { me } = useAuth()
  const ownerId = useState<string | null>('auth-owner-id', () => me.value?.id || null)
  const owner = computed(() => ownerKey(ownerId.value || me.value?.id))
  const cookieStyle = (() => {
    if (!import.meta.server) return null
    const cookieHeader = useRequestHeaders(['cookie']).cookie || ''
    const raw = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${STYLE_KEY}=`))?.slice(STYLE_KEY.length + 1)
    // SSR identity is obtained from the request-scoped auth-me async data.
    const serverOwner = ownerKey(ownerId.value || me.value?.id)
    let decoded: string | undefined
    try { decoded = raw ? decodeURIComponent(raw) : undefined } catch { decoded = undefined }
    return decodeCookieValue(decoded, serverOwner)
  })()
  const initialStyle: AppStyle = cookieStyle ?? 'classic'
  const appStyle = useState<AppStyle>('app-style', () => initialStyle)
  const appVersion = computed<AppVersion>(() => versionOf(appStyle.value))
  const shell = computed<ShellName>(() => shellOf(appStyle.value))
  /** 「新版」= 非 Classic。A/B/C 共用这个语义（草稿保留、换篇不清屏都按它判断）。 */
  const isV2 = computed(() => appStyle.value !== 'classic')
  const isMinimal = computed(() => appStyle.value === 'v2-minimal')
  const isEditorial = computed(() => appStyle.value === 'v2-editorial')
  const isWorkbench = computed(() => appStyle.value === 'v2-workbench')
  const lastNewStyle = useState<AppStyle>('app-last-new-style', () => 'v2-minimal')
  const scrollTransfer = useState<number>('app-style-scroll-transfer', () => 0)
  const appStyleMeta = APP_STYLE_META.map(({ style, label, hint }) => ({ id: style, label, hint }))

  const apply = (style: AppStyle) => {
    appStyle.value = style
    if (style !== 'classic') lastNewStyle.value = style
    if (import.meta.client) {
      const root = document.documentElement
      root.setAttribute('data-style', style)
      root.setAttribute('data-app', versionOf(style))
    }
  }
  const persist = (style: AppStyle, account = owner.value) => {
    const version = versionOf(style)
    try {
      localStorage.setItem(`${STYLE_KEY}:${account}`, style)
      localStorage.setItem(APP_KEY, version)
    } catch { /* localStorage can be unavailable */ }
    try {
      const value = encodeCookieValue(account, style)
      document.cookie = `${STYLE_KEY}=${value}; path=/; max-age=31536000; samesite=lax`
      // Preserve the old cookie projection for existing V1/V2 integrations.
      document.cookie = `${APP_KEY}=${version}; path=/; max-age=31536000; samesite=lax`
    } catch { /* cookie writes can be unavailable */ }
  }
  const syncRoot = (style: AppStyle) => {
    if (!import.meta.client) return
    document.documentElement.setAttribute('data-style', style)
    document.documentElement.setAttribute('data-app', versionOf(style))
  }
  const runFlushers = async () => {
    for (const flush of [...flushers]) {
      try { await flush() } catch { /* a failed draft flush must not strand the UI */ }
    }
  }
  /** Restore the handoff position after a KeepAlive shell is activated. */
  let restoreEpoch = 0
  const restoreShellScroll = (target: ShellName) => {
    if (!import.meta.client || !scrollTransfer.value) return
    const epoch = ++restoreEpoch
    const desired = scrollTransfer.value
    const started = performance.now()
    const attempt = () => {
      if (epoch !== restoreEpoch) return
      const elapsed = performance.now() - started
      const current = document.querySelector<HTMLElement>(`[data-shell="${target}"] main[data-scroll-root]`)
      if (!current) {
        if (elapsed < 700) requestAnimationFrame(attempt)
        return
      }
      const max = Math.max(0, current.scrollHeight - current.clientHeight)
      if (desired > 0 && max < 1 && elapsed < 700) {
        requestAnimationFrame(attempt)
        return
      }
      const targetTop = Math.min(desired, max)
      const previousBehavior = current.style.scrollBehavior
      current.style.scrollBehavior = 'auto'
      if (Math.abs(current.scrollTop - targetTop) > 1) current.scrollTop = targetTop
      const applied = current.scrollTop
      current.style.scrollBehavior = previousBehavior
      // Keep correcting through the layout/activation settle window. A KeepAlive
      // activation can run a later scroll reset after the first successful write.
      if (elapsed < 700) {
        requestAnimationFrame(attempt)
      } else {
        scrollTransfer.value = Math.abs(applied - targetTop) <= 1 ? applied : targetTop
      }
    }
    requestAnimationFrame(attempt)
  }
  const setAppStyle = async (next: AppStyle) => {
    const target = normalizeAppStyle(next)
    if (target === appStyle.value) return
    const from = appStyle.value
    // Capture before async draft flushers: a flusher may trigger a render that resets the
    // outgoing shell's scroll host before the style handoff starts.
    const scroller = document.querySelector<HTMLElement>(`[data-shell="${shellOf(from)}"] main[data-scroll-root]`)
    const previousTop = scroller?.scrollTop ?? scrollTransfer.value
    scrollTransfer.value = previousTop
    await runFlushers()
    const root = document.documentElement
    const swap = () => { apply(target); persist(target) }
    // Shell replacement must commit synchronously before measuring the new scroll host.
    // ViewTransition defers its update callback, which can race the scroll handoff.
    root.classList.add('theme-switching')
    swap()
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')))
    setTimeout(() => root.classList.remove('theme-switching'), 260)
    await nextTick()
    restoreShellScroll(shellOf(target))
    if (from === 'classic' && target !== 'classic') lastNewStyle.value = target
  }
  const setAppVersion = async (version: AppVersion) => setAppStyle(normalizeAppVersion(version) === 'v2' ? lastNewStyle.value : 'classic')
  const toggleAppVersion = () => setAppStyle(appStyle.value === 'classic' ? lastNewStyle.value : 'classic')

  if (import.meta.client && !clientSyncInitialized) {
    clientSyncInitialized = true
    onMounted(() => {
      const storageKey = `${STYLE_KEY}:${owner.value}`
      let stored: string | null = null
      try { stored = localStorage.getItem(storageKey) } catch { /* ignore */ }
      if (isAppStyle(stored)) {
        apply(stored)
        persist(stored)
      } else {
        // Never migrate the old global key: it cannot be attributed to this account.
        syncRoot(appStyle.value)
        persist(appStyle.value)
      }
    })

    const onStorage = (event: StorageEvent) => {
      if (event.key === `${STYLE_KEY}:${owner.value}` && isAppStyle(event.newValue)) {
        apply(event.newValue)
        persist(event.newValue)
      }
    }
    watch(owner, (nextOwner) => {
      let saved: string | null = null
      try { saved = localStorage.getItem(`${STYLE_KEY}:${nextOwner}`) } catch { /* ignore */ }
      if (isAppStyle(saved)) {
        apply(saved)
        persist(saved, nextOwner)
      } else {
        apply('classic')
        persist('classic', nextOwner)
      }
    })
    window.addEventListener('storage', onStorage)
  }

  return {
    appVersion, appStyle, shell, isV2, isMinimal, isEditorial, isWorkbench,
    appStyleMeta, lastNewStyle, scrollTransfer,
    setAppStyle, setAppVersion, toggleAppVersion, restoreShellScroll,
    appVersionMeta: APP_VERSION_META
  }
}
