import { onMounted } from 'vue'

/**
 * 明暗主题（theme）—— 与皮肤（skin，见 useSkin.ts）正交。
 *
 * 状态必须走 useState 单源：图标栏（RailNav）与顶栏用户菜单（default.vue）各调用一次
 * `useTheme()`，如果各持一份 `ref(false)`，点了图标栏之后菜单里的文案不会变（实测缺陷）。
 * 顺带把 localStorage 的读写包起来：隐私模式下 setItem 会抛，
 * 一旦抛出，`theme-switching` 类就会永久驻留在 <html> 上（它会压住全站动效与 reduced-motion）。
 */
export const useTheme = () => {
  const isDark = useState<boolean>('theme-is-dark', () => false)

  const releaseSwitchingClass = () => {
    document.documentElement.classList.remove('theme-switching')
  }

  const toggleTheme = () => {
    // 切换瞬间统一过渡时长，避免各部分变化不同步（割裂感）
    document.documentElement.classList.add('theme-switching')
    const next = !isDark.value
    isDark.value = next
    if (next) {
      document.documentElement.classList.add('dark')
      try { localStorage.setItem('theme', 'dark') } catch { /* 隐私模式禁写 */ }
    } else {
      document.documentElement.classList.remove('dark')
      try { localStorage.setItem('theme', 'light') } catch { /* 隐私模式禁写 */ }
    }
    // 双 rAF：确保新主题样式应用后再移除统一过渡
    requestAnimationFrame(() => {
      requestAnimationFrame(releaseSwitchingClass)
    })
    // 后台标签页会节流 rAF，双 rAF 可能长时间不触发；定时兜底，保证类一定被摘掉
    window.setTimeout(releaseSwitchingClass, 260)
  }

  onMounted(() => {
    let saved: string | null = null
    try { saved = localStorage.getItem('theme') } catch { /* 隐私模式禁读 */ }
    if (saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      isDark.value = true
      document.documentElement.classList.add('dark')
    } else {
      // 状态与 DOM 对齐：内联脚本可能已经加过 .dark（例如同一页面重新挂载）
      isDark.value = document.documentElement.classList.contains('dark')
    }
  })

  return { isDark, toggleTheme }
}
