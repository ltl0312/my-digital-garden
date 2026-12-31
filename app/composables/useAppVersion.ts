import {
  LAYOUT_MODE_META,
  resolveLayoutFromStored,
  toLegacyAppStyle,
  type LayoutMode,
  type LegacyAppStyle
} from '~/utils/layoutMode'

/**
 * 外观布局状态机（向后兼容旧版 useAppVersion 全部导出接口）：
 * - 三档常驻模式：browse(经典双栏) / reading(极简阅读) / workbench(三栏工作台)
 * - 独立沉浸开关：immersive（记住进入前的常驻模式，退出原路返回）
 * - 自动无损读取旧 localStorage / Cookie 中的 classic / v2-minimal / v2-editorial / v2-workbench
 */
export const APP_KEY = 'garden-app-version'
export const STYLE_KEY = 'garden-ui-style'
export type AppVersion = 'v1' | 'v2'
export type AppStyle = LegacyAppStyle
export type ShellName = 'v1' | 'minimal' | 'editorial' | 'workbench'

export interface AppStyleMeta {
  style: AppStyle
  label: string
  hint: string
  shell: ShellName
}

export const APP_STYLE_META: AppStyleMeta[] = [
  { style: 'classic', label: '经典双栏', hint: '左侧目录树 + 主区浏览', shell: 'v1' },
  { style: 'v2-minimal', label: '极简阅读', hint: '默认收起侧栏，聚焦单列正文', shell: 'minimal' },
  { style: 'v2-editorial', label: '沉浸专注', hint: '隐藏周边 chrome，专注阅读写作', shell: 'editorial' },
  { style: 'v2-workbench', label: '三栏工作台', hint: '目录 / 列表 / 正文并排连续阅览', shell: 'workbench' }
]

export const BASE_STYLES: readonly AppStyle[] = ['classic', 'v2-minimal', 'v2-workbench'] as const
export const isBaseStyle = (style: AppStyle): boolean => BASE_STYLES.includes(style)

const STYLE_IDS: readonly string[] = APP_STYLE_META.map(item => item.style)
export const isAppStyle = (v: unknown): v is AppStyle => typeof v === 'string' && STYLE_IDS.includes(v)
export function normalizeAppStyle(v: unknown): AppStyle {
  const resolved = resolveLayoutFromStored(v)
  return toLegacyAppStyle(resolved.mode, resolved.immersive)
}
export function normalizeAppVersion(v: unknown): AppVersion { return v === 'v2' ? 'v2' : 'v1' }
export function shellOf(style: AppStyle): ShellName {
  return APP_STYLE_META.find(item => item.style === style)?.shell ?? 'v1'
}

const ownerKey = (id: unknown) => (typeof id === 'string' && id.trim() ? id.trim() : 'anon')
const encodeCookieValue = (owner: string, style: AppStyle) => `${encodeURIComponent(owner)}~${style}`
const decodeCookieValue = (raw: string | undefined, owner: string): AppStyle | null => {
  if (!raw) return null
  const [encodedOwner, candidate] = raw.split('~')
  try {
    if (decodeURIComponent(encodedOwner || '') !== owner) return null
  } catch { return null }
  if (!candidate) return null
  const resolved = resolveLayoutFromStored(candidate)
  return isAppStyle(candidate) || candidate === 'browse' || candidate === 'reading' || candidate === 'workbench'
    ? toLegacyAppStyle(resolved.mode, resolved.immersive)
    : null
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
    const raw = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${STYLE_KEY}=`))
      ?.slice(STYLE_KEY.length + 1)
    const serverOwner = ownerKey(ownerId.value || me.value?.id)
    let decoded: string | undefined
    try { decoded = raw ? decodeURIComponent(raw) : undefined } catch { decoded = undefined }
    return decodeCookieValue(decoded, serverOwner)
  })()

  const initialStyle: AppStyle = cookieStyle ?? 'classic'
  const appStyle = useState<AppStyle>('app-style', () => initialStyle)
  const lastBaseStyle = useState<AppStyle>('app-last-base-style', () =>
    isBaseStyle(initialStyle) ? initialStyle : 'classic'
  )
  const scrollTransfer = useState<number>('app-style-scroll-transfer', () => 0)

  const resolved = computed(() => {
    const fallbackBase = resolveLayoutFromStored(lastBaseStyle.value).mode
    return resolveLayoutFromStored(appStyle.value, fallbackBase)
  })

  const layoutMode = computed<LayoutMode>(() => resolved.value.mode)
  const isImmersive = computed(() => resolved.value.immersive)
  const appVersion = computed<AppVersion>(() => 'v2')
  const shell = computed<ShellName>(() => shellOf(appStyle.value))
  const isV2 = computed(() => appStyle.value !== 'classic')
  const isMinimal = computed(() => layoutMode.value === 'reading' && !isImmersive.value)
  const isEditorial = computed(() => isImmersive.value)
  const isWorkbench = computed(() => layoutMode.value === 'workbench' && !isImmersive.value)
  const baseStyle = computed<AppStyle>(() => (isImmersive.value ? lastBaseStyle.value : appStyle.value))

  const appStyleMeta = APP_STYLE_META.map(({ style, label, hint }) => ({ id: style, label, hint }))
  const baseStyleMeta = appStyleMeta.filter(item => isBaseStyle(item.id))

  const syncRoot = (style: AppStyle) => {
    if (!import.meta.client) return
    const state = resolveLayoutFromStored(style, resolveLayoutFromStored(lastBaseStyle.value).mode)
    const root = document.documentElement
    root.setAttribute('data-style', style)
    root.setAttribute('data-layout', state.mode)
    root.setAttribute('data-immersive', state.immersive ? '1' : '0')
    root.setAttribute('data-app', 'v2')
  }

  const apply = (style: AppStyle) => {
    appStyle.value = style
    if (isBaseStyle(style)) lastBaseStyle.value = style
    syncRoot(style)
  }

  const persist = (style: AppStyle, account = owner.value) => {
    try {
      localStorage.setItem(`${STYLE_KEY}:${account}`, style)
      localStorage.setItem(APP_KEY, 'v2')
    } catch { /* ignore */ }
    try {
      const value = encodeCookieValue(account, style)
      document.cookie = `${STYLE_KEY}=${value}; path=/; max-age=31536000; samesite=lax`
      document.cookie = `${APP_KEY}=v2; path=/; max-age=31536000; samesite=lax`
    } catch { /* ignore */ }
  }

  const runFlushers = async () => {
    for (const flush of [...flushers]) {
      try { await flush() } catch { /* ignore */ }
    }
  }

  /** 单一主壳下不再销毁重挂 main[data-scroll-root]，保留空操作函数兼容旧调用 */
  const restoreShellScroll = (_target?: ShellName) => {}

  const setAppStyle = async (next: AppStyle | LayoutMode) => {
    const target = normalizeAppStyle(next)
    if (target === appStyle.value) return
    await runFlushers()
    if (!import.meta.client) {
      apply(target)
      persist(target)
      return
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const startVT = (document as unknown as {
      startViewTransition?: (cb: () => void) => { finished?: Promise<unknown> }
    }).startViewTransition
    if (!reduce && typeof startVT === 'function') {
      try {
        startVT.call(document, () => {
          apply(target)
          persist(target)
        })
        return
      } catch { /* fallback below */ }
    }
    apply(target)
    persist(target)
  }

  const setLayoutMode = (mode: LayoutMode) => {
    const meta = LAYOUT_MODE_META.find((m) => m.mode === mode)
    return setAppStyle(meta ? meta.legacyStyle : 'classic')
  }

  const toggleImmersive = () => setAppStyle(isImmersive.value ? baseStyle.value : 'v2-editorial')

  if (import.meta.client && !clientSyncInitialized) {
    clientSyncInitialized = true
    onMounted(() => {
      const storageKey = `${STYLE_KEY}:${owner.value}`
      let stored: string | null = null
      try { stored = localStorage.getItem(storageKey) } catch { /* ignore */ }
      if (stored && (isAppStyle(stored) || stored === 'browse' || stored === 'reading' || stored === 'workbench')) {
        const normalized = normalizeAppStyle(stored)
        apply(normalized)
        persist(normalized)
      } else {
        syncRoot(appStyle.value)
        persist(appStyle.value)
      }
    })

    const onStorage = (event: StorageEvent) => {
      if (event.key === `${STYLE_KEY}:${owner.value}` && event.newValue) {
        const normalized = normalizeAppStyle(event.newValue)
        apply(normalized)
      }
    }

    watch(owner, (nextOwner) => {
      let saved: string | null = null
      try { saved = localStorage.getItem(`${STYLE_KEY}:${nextOwner}`) } catch { /* ignore */ }
      const normalized = saved ? normalizeAppStyle(saved) : 'classic'
      apply(normalized)
      persist(normalized, nextOwner)
    })

    window.addEventListener('storage', onStorage)
  }

  return {
    appVersion, appStyle, layoutMode, shell, isV2, isMinimal, isEditorial, isWorkbench,
    appStyleMeta, baseStyleMeta, baseStyle, isImmersive, lastBaseStyle, scrollTransfer,
    setAppStyle, setLayoutMode, toggleImmersive, restoreShellScroll
  }
}
