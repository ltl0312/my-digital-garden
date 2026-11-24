/**
 * App appearance registry —— 三套常驻模式（经典 / 极简 / 工作台）+ 一层沉浸视图。
 *
 * 三根轴彼此正交：
 *   · 风格轴 `appStyle`：classic | v2-minimal | v2-editorial | v2-workbench（本文件）
 *   · 皮肤轴 `skin`：dawn | aurora（useSkin）
 *   · 明暗轴 `theme`：light | dark（useTheme）
 *
 * v2.6.0 起不再对外暴露「旧版 / 新版」二元选择：导航栏只有一个常驻模式下拉框
 * （经典 / 极简 / 工作台）+ 一颗沉浸开关。沉浸（v2-editorial）是叠在当前常驻模式上的
 * 临时视图 —— 进入时记住 `lastBaseStyle`，退出时原路返回，而不是另一套并列的模式。
 *
 * `data-app` 仍是 v1|v2 二值（V1 是经典骨架，其余都算 V2 分支），它已纯属内部实现：
 * 只为让 `app-v2.css` 里以 `html[data-app="v2"]` 为前缀的通用规则继续生效，没有 UI 入口。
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
  { style: 'classic', label: '经典', hint: '经典导航与熟悉的工作区', shell: 'v1' },
  { style: 'v2-minimal', label: '极简', hint: '单列阅读 + 命令栏', shell: 'minimal' },
  { style: 'v2-editorial', label: '沉浸', hint: '杂志目录 + 覆盖抽屉', shell: 'editorial' },
  { style: 'v2-workbench', label: '工作台', hint: '三栏高密度连续阅览', shell: 'workbench' }
]

/** 常驻模式 = 用户真正「待在」的那套骨架；沉浸只是叠在它上面的一层临时视图。 */
export const BASE_STYLES: readonly AppStyle[] = ['classic', 'v2-minimal', 'v2-workbench'] as const

export const isBaseStyle = (style: AppStyle): boolean => BASE_STYLES.includes(style)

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
  const lastBaseStyle = useState<AppStyle>('app-last-base-style', () => 'classic')
  const scrollTransfer = useState<number>('app-style-scroll-transfer', () => 0)
  const appStyleMeta = APP_STYLE_META.map(({ style, label, hint }) => ({ id: style, label, hint }))
  /** 下拉框只列常驻模式（经典 / 极简 / 工作台），沉浸是单独一颗开关按钮。 */
  const baseStyleMeta = appStyleMeta.filter(item => isBaseStyle(item.id))
  /** 沉浸态：进入后记住「从哪来」，退出时原路返回。 */
  const isImmersive = computed(() => appStyle.value === 'v2-editorial')
  const baseStyle = computed<AppStyle>(() => isImmersive.value ? lastBaseStyle.value : appStyle.value)

  const apply = (style: AppStyle) => {
    appStyle.value = style
    if (isBaseStyle(style)) lastBaseStyle.value = style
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
  }
  /**
   * 沉浸开关：进入时记住当前常驻模式（经典/极简/工作台），再点一次原路返回。
   * 「旧版 / 新版」二元轴已废弃，所以这里不再投影 appVersion。
   */
  const toggleImmersive = () => setAppStyle(isImmersive.value ? baseStyle.value : 'v2-editorial')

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
    appStyleMeta, baseStyleMeta, baseStyle, isImmersive, lastBaseStyle, scrollTransfer,
    setAppStyle, toggleImmersive, restoreShellScroll
  }
}
