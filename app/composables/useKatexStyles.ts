import type { Ref } from 'vue'

let loaded = false
let loadingPromise: Promise<unknown> | null = null

/**
 * 按需加载 KaTeX 样式：仅当正文 HTML 实际包含数学公式节点（class="katex"）时才加载一次，
 * 避免全站首页、列表、管理后台和非数学笔记白白下载 KaTeX CSS 与数学字体。
 */
export function useKatexStyles(htmlContent: Ref<string | null | undefined>) {
  const ensure = () => {
    if (!import.meta.client || loaded) return
    const html = htmlContent.value || ''
    if (!html.includes('katex')) return
    if (!loadingPromise) {
      loadingPromise = import('katex/dist/katex.min.css')
        .then(() => { loaded = true })
        .catch(() => { loadingPromise = null })
    }
  }

  onMounted(ensure)
  watch(htmlContent, ensure)
}
