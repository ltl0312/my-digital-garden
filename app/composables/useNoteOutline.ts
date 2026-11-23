import type { Ref } from 'vue'

/**
 * 笔记大纲（TOC）的单一实现：标题提取 + 滚动高亮 + 阅读进度。
 *
 * 为什么抽出来：A/B/C 三套详情壳都要「目录 + 进度」，但它们的**载体**完全不同 ——
 * A 是需时打开的抽屉，B 是贴边抽屉，C 是右栏常驻。若把这份逻辑留在 TocRail 里，
 * 每个壳要么套一个只读的 TocRail（载体形态被锁死），要么各抄一份正则与 IntersectionObserver
 * （三份漂移的经典开局）。这里只导出**数据与行为**，载体由调用方决定。
 *
 * 约定（与 ArticleReader 渲染的 DOM 对齐）：
 *   · 标题来源是 `note.htmlContent`，按出现顺序与正文里的 h2/h3 一一对应，用**索引**对齐
 *     （文本匹配会被行内代码/强调标记打偏）；
 *   · 滚动容器是骨架里的 `main[data-scroll-root]`，不是 window —— V1/V2 都是内层滚动；
 *   · 正文锚点在 `[data-article-body]` 内部。
 */
export interface OutlineItem {
  title: string
  level: number
}

export function useNoteOutline(note: Ref<any>) {
  const headings = computed<OutlineItem[]>(() => {
    const html = note.value?.htmlContent
    if (!html) return []
    const out: OutlineItem[] = []
    const re = /<h([23])[^>]*>(.*?)<\/h\1>/g
    let m: RegExpExecArray | null
    while ((m = re.exec(html)) !== null) {
      const title = (m[2] ?? '').replace(/<[^>]+>/g, '').trim()
      if (title) out.push({ title, level: Number(m[1]) })
    }
    return out
  })

  const activeIdx = ref(-1)
  const progress = ref(0)
  /** 目录列表容器：活动项要跟随滚动时需直接改它的 scrollTop */
  const listEl = ref<HTMLElement | null>(null)

  let io: IntersectionObserver | null = null

  /** 活动项跟随：只改列表自身的 scrollTop，绝不 scrollIntoView（会连带滚正文） */
  watch(activeIdx, async (i) => {
    if (i < 0) return
    await nextTick()
    const ul = listEl.value
    const btn = ul?.querySelectorAll('button')[i] as HTMLElement | undefined
    if (!ul || !btn) return
    const ub = ul.getBoundingClientRect()
    const bb = btn.getBoundingClientRect()
    if (bb.top >= ub.top && bb.bottom <= ub.bottom) return
    ul.scrollTop += bb.top < ub.top ? bb.top - ub.top : bb.bottom - ub.bottom
  })

  const rootOf = () => document.querySelector('[data-scroll-root]') as HTMLElement | null
  const headsOf = () => Array.from(
    document.querySelectorAll('[data-article-body] h2, [data-article-body] h3')
  ) as HTMLElement[]

  /** 挂到当前正文上；正文换了要重新 bind（v-html 会整块替换节点） */
  const bind = () => {
    if (!import.meta.client) return
    const root = rootOf()
    const heads = headsOf()
    io?.disconnect()
    io = null
    if (!root || !heads.length) return

    const onScroll = () => {
      const sh = root.scrollHeight - root.clientHeight
      progress.value = sh > 0 ? Math.min(100, Math.max(0, (root.scrollTop / sh) * 100)) : 0
    }
    root.addEventListener('scroll', onScroll, { passive: true })
    onScroll()

    io = new IntersectionObserver((entries) => {
      const visible = entries.filter(e => e.isIntersecting)
      const top = visible[0]
      if (!top) return
      const idx = heads.indexOf(top.target as HTMLElement)
      if (idx >= 0) activeIdx.value = idx
    }, { root, rootMargin: '-8% 0px -78% 0px', threshold: 0 })

    heads.forEach(h => io!.observe(h))

    onScopeDispose(() => {
      root.removeEventListener('scroll', onScroll)
      io?.disconnect()
      io = null
    })
  }

  const reset = () => {
    activeIdx.value = -1
    progress.value = 0
    io?.disconnect()
    io = null
  }

  onMounted(() => nextTick(bind))
  watch(() => note.value?.slug, () => { reset(); nextTick(bind) })
  // 同一篇被外部改过（保存后 watcher 回灌、409 重读）也要重新对齐
  watch(() => note.value?.htmlContent, () => { nextTick(bind) })

  const scrollTo = (i: number) => {
    headsOf()[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return { headings, activeIdx, progress, listEl, bind, reset, scrollTo }
}
