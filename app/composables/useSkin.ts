import { computed, onBeforeUnmount, onMounted } from 'vue'

/**
 * 皮肤（skin）与明暗（theme）是两条**正交**的轴：
 *   · theme  → `localStorage['theme'] ∈ {dark, light}` + `<html class="dark">`（useTheme 管）
 *   · skin   → `localStorage['garden-skin'] ∈ {dawn, aurora}` + `<html data-skin="…">`（本文件管）
 *
 * 三条硬约束（改动前先读）：
 * 1. **不得把皮肤编码进 theme 值**（例如 'aurora-dark'）。旧版本回滚后仍要能按原语义读回 theme，
 *    一旦耦合，回滚即丢设置；三态明暗（system/light/dark）将来也做不干净。
 * 2. **首帧必须由 nuxt.config.ts 的 head 内联脚本决定**（与 .dark 同一段、同源判定）。
 *    本文件只在挂载后对齐状态，绝不负责"第一次上色"——否则冷启动会先闪一帧 dawn。
 * 3. **切换不得重挂载任何东西**：只改 <html> 的属性，路由、滚动位置、编辑态、草稿全部存活。
 */
export type SkinId = 'dawn' | 'aurora'

export interface SkinMeta {
  id: SkinId
  label: string
  hint: string
}

export const SKIN_KEY = 'garden-skin'
export const SKIN_DEFAULT: SkinId = 'dawn'

/** 入口按钮与切换器共用这一份定义（标签、提示语不各写一遍） */
export const SKIN_META: readonly SkinMeta[] = [
  { id: 'dawn', label: '经典', hint: '暖纸 · 墨绿' },
  { id: 'aurora', label: '流光', hint: '冷雾 · 靛蓝' },
] as const

/**
 * localStorage 是用户能写坏的地方（旧结构、手改、同步工具回放、大小写）。
 * 只认白名单里的两个值，其余一律静默回落 dawn —— 不报错、不发请求、不清空其它键。
 */
export const normalizeSkin = (raw: unknown): SkinId =>
  raw === 'aurora' || raw === 'dawn' ? raw : SKIN_DEFAULT

const readStoredSkin = (): SkinId => {
  try {
    return normalizeSkin(localStorage.getItem(SKIN_KEY))
  } catch {
    // 隐私模式 / 禁写环境：读不到就是默认值，不打扰用户
    return SKIN_DEFAULT
  }
}

const persistSkin = (id: SkinId) => {
  try {
    localStorage.setItem(SKIN_KEY, id)
  } catch {
    // 禁写环境下降级为"本会话生效"，功能不消失、不抛未捕获异常
  }
}

const paintSkin = (id: SkinId) => {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute('data-skin', id)
}

export const useSkin = () => {
  // useState：全应用单源。多个组件（图标栏 / 顶栏切换器 / 用户菜单）同时持有也永远一致
  const skin = useState<SkinId>('skin-id', () => SKIN_DEFAULT)
  const isAurora = computed(() => skin.value === 'aurora')

  /** 真正的落点：改状态 + 改属性 + 落盘。除此之外不做任何事。 */
  const commit = (next: SkinId) => {
    skin.value = next
    paintSkin(next)
    persistSkin(next)
  }

  /**
   * 兜底路径（无 View Transition / 用户要求减少动效）：
   * 复用 main.css 的 `.theme-switching`（它会把全站颜色过渡统一到 0.2s），
   * 只改属性 → 颜色与阴影一起淡过去，不会出现"一半已经变色"的割裂感。
   */
  const swapWithClassTransition = (next: SkinId) => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.classList.add('theme-switching')
    commit(next)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => root.classList.remove('theme-switching'))
    })
    // 双 rAF 在后台标签页会被节流到几乎不触发；加一道定时兜底，
    // 避免 .theme-switching 永久驻留（驻留会让 reduced-motion 失效并压住全站动效）
    window.setTimeout(() => root.classList.remove('theme-switching'), 260)
  }

  /** 交叉淡入：View Transition 可用时走它，文档树只改一个属性，快照由浏览器合成 */
  const swapWithViewTransition = (next: SkinId) => {
    const root = document.documentElement
    const release = () => root.classList.remove('skin-vt')
    // .skin-vt 期间关闭元素级 transition（见 skin-aurora.css 第 7 节）：
    // 否则"整页交叉淡入"与"每个元素各自变色"叠在一起，观感发糊
    root.classList.add('skin-vt')
    let handle: { finished?: Promise<unknown> } | undefined
    try {
      // startViewTransition 尚未进 lib.dom 的稳定类型定义，用局部断言而不是全局 any
      const start = (document as unknown as {
        startViewTransition?: (cb: () => void) => { finished?: Promise<unknown> }
      }).startViewTransition
      handle = start?.call(document, () => commit(next))
    } catch {
      release()
      swapWithClassTransition(next)
      return
    }
    const done = () => release()
    if (handle?.finished) handle.finished.then(done, done)
    else done()
    // 过渡被跳过 / 页面不可见时 finished 可能不 settle，兜底摘掉类
    window.setTimeout(release, 900)
  }

  const setSkin = (id: SkinId | string) => {
    if (typeof document === 'undefined') return
    const next = normalizeSkin(id)
    // 状态一致时仍然对齐一次属性：SSR 首帧由内联脚本上色，属性缺失时这里是唯一修复点
    if (document.documentElement.getAttribute('data-skin') === next) {
      skin.value = next
      return
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const canTransition =
      !reduce &&
      typeof (document as unknown as { startViewTransition?: unknown }).startViewTransition === 'function'
    if (!canTransition) swapWithClassTransition(next)
    else swapWithViewTransition(next)
  }

  const toggleSkin = () => setSkin(skin.value === 'aurora' ? 'dawn' : 'aurora')

  const onStorage = (e: StorageEvent) => {
    // 跨标签同步：另一个标签改了皮肤，这里跟着切（来回写盘不会造成死循环，
    // 因为写入的是同一个值，setSkin 在属性已一致时会直接 return）
    if (e.key !== SKIN_KEY) return
    if (e.newValue == null || normalizeSkin(e.newValue) === document.documentElement.getAttribute('data-skin')) return
    setSkin(e.newValue)
  }

  onMounted(() => {
    const stored = readStoredSkin()
    // 内联脚本已经上过色，这里只做状态对齐（属性不一致的极端情况才重绘）
    if (skin.value !== stored) skin.value = stored
    if (document.documentElement.getAttribute('data-skin') !== stored) paintSkin(stored)
    window.addEventListener('storage', onStorage)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('storage', onStorage)
  })

  return { skin, isAurora, setSkin, toggleSkin, skinMeta: SKIN_META }
}
