import { onMounted } from 'vue'

/**
 * 明暗主题（theme）—— 与皮肤（skin，见 useSkin.ts）正交。
 * 切换优先走浏览器 View Transition 平滑交叉溶化（240ms），不支持或用户开启减少动效时
 * 退回同步 `.theme-switching` 类过渡，彻底消除硬切闪烁。
 */
export const useTheme = () => {
  const isDark = useState<boolean>('theme-is-dark', () => false)

  const commit = (next: boolean) => {
    isDark.value = next
    if (next) {
      document.documentElement.classList.add('dark')
      try { localStorage.setItem('theme', 'dark') } catch { /* 隐私模式禁写 */ }
    } else {
      document.documentElement.classList.remove('dark')
      try { localStorage.setItem('theme', 'light') } catch { /* 隐私模式禁写 */ }
    }
  }

  const swapWithClassTransition = (next: boolean) => {
    const root = document.documentElement
    const release = () => root.classList.remove('theme-switching')
    root.classList.add('theme-switching')
    commit(next)
    requestAnimationFrame(() => requestAnimationFrame(release))
    window.setTimeout(release, 280)
  }

  const toggleTheme = () => {
    if (typeof document === 'undefined') return
    const next = !isDark.value
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const startVT = (document as unknown as {
      startViewTransition?: (cb: () => void) => { finished?: Promise<unknown> }
    }).startViewTransition

    if (reduce || typeof startVT !== 'function') {
      swapWithClassTransition(next)
      return
    }

    const root = document.documentElement
    const release = () => root.classList.remove('skin-vt')
    root.classList.add('skin-vt')
    try {
      const handle = startVT.call(document, () => commit(next))
      if (handle?.finished) handle.finished.then(release, release)
      else release()
    } catch {
      release()
      swapWithClassTransition(next)
      return
    }
    window.setTimeout(release, 600)
  }

  onMounted(() => {
    let saved: string | null = null
    try { saved = localStorage.getItem('theme') } catch { /* 隐私模式禁读 */ }
    if (saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      isDark.value = true
      document.documentElement.classList.add('dark')
    } else {
      isDark.value = document.documentElement.classList.contains('dark')
    }
  })

  return { isDark, toggleTheme }
}
