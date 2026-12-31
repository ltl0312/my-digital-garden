import type { Ref } from 'vue'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function getFocusableElements(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('inert') && el.offsetParent !== null
  )
}

/**
 * 统一浮层焦点陷阱（Dialog / Sheet / CommandCenter / ImportDialog 共用）：
 * - 打开时记录触发元素并将焦点移入容器（优先首个可聚焦控件，否则容器自身）
 * - Tab / Shift+Tab 在容器内循环，不逃逸到背景页面
 * - Esc 调用 onEscape
 * - 关闭时自动归还焦点给原触发元素
 */
export function useFocusTrap(
  container: Ref<HTMLElement | null>,
  active: Ref<boolean>,
  opts: { onEscape?: () => void } = {}
) {
  let prevFocused: HTMLElement | null = null

  const onKeydown = (e: KeyboardEvent) => {
    if (!active.value) return
    if (e.key === 'Escape' && opts.onEscape) {
      e.preventDefault()
      e.stopPropagation()
      opts.onEscape()
      return
    }
    if (e.key !== 'Tab') return
    const items = getFocusableElements(container.value)
    if (!items.length) {
      e.preventDefault()
      container.value?.focus()
      return
    }
    const first = items[0]!
    const last = items[items.length - 1]!
    const cur = document.activeElement as HTMLElement | null
    if (e.shiftKey) {
      if (!cur || cur === first || !container.value?.contains(cur)) {
        e.preventDefault()
        last.focus()
      }
    } else if (!cur || cur === last || !container.value?.contains(cur)) {
      e.preventDefault()
      first.focus()
    }
  }

  watch(active, async (on) => {
    if (!import.meta.client) return
    if (on) {
      prevFocused = document.activeElement as HTMLElement | null
      document.addEventListener('keydown', onKeydown, true)
      await nextTick()
      const items = getFocusableElements(container.value)
      if (items.length) items[0]!.focus()
      else container.value?.focus()
    } else {
      document.removeEventListener('keydown', onKeydown, true)
      const target = prevFocused
      prevFocused = null
      nextTick(() => target?.focus?.())
    }
  }, { immediate: true })

  onBeforeUnmount(() => {
    if (import.meta.client) document.removeEventListener('keydown', onKeydown, true)
  })
}
