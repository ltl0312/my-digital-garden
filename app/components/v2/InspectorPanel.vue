<script setup lang="ts">
import { ListTree, ArrowUp, Hash } from 'lucide-vue-next'

/**
 * 检视器（V2 右侧栏）：目录 + 阅读进度 + 回到顶部。
 *
 * 为什么从 DOM 派生大纲而不是从数据取：
 *   正文由 ArticleReader 渲染，标题层级/锚点 id 由渲染结果决定（含 katex、代码块内的
 *   伪标题等）。读渲染后的 h2/h3 才与"眼睛看到的结构"完全一致，也就不用给
 *   ArticleReader / TocRail 增加任何 props 契约 —— V2 的开关不会波及 V1 的组件。
 *
 * 只在详情页出现；宽度 <1280 时由外壳隐藏（改由页面内的目录抽屉承载，行为与 V1 一致）。
 */
const route = useRoute()
const headings = ref<{ id: string; text: string; level: number }[]>([])
const activeId = ref('')
const progress = ref(0)

const isDetail = computed(() => route.path.startsWith('/notes/') && route.path !== '/notes')

let mo: MutationObserver | null = null
let scroller: HTMLElement | null = null

const collect = () => {
  const root = document.querySelector('main[data-scroll-root] article')
  if (!root) { headings.value = []; return }
  const out: { id: string; text: string; level: number }[] = []
  root.querySelectorAll('h2, h3').forEach((el, i) => {
    const text = (el.textContent || '').trim()
    if (!text) return
    if (!el.id) el.id = `v2-h-${i}`
    out.push({ id: el.id, text, level: el.tagName === 'H2' ? 2 : 3 })
  })
  headings.value = out
}

const onScroll = () => {
  if (!scroller) return
  const max = scroller.scrollHeight - scroller.clientHeight
  progress.value = max > 0 ? Math.min(1, scroller.scrollTop / max) : 0
  let current = ''
  for (const h of headings.value) {
    const el = document.getElementById(h.id)
    if (!el) continue
    if (el.getBoundingClientRect().top <= 120) current = h.id
    else break
  }
  activeId.value = current
  // 跳转到锚点后 URL 不变（与既有 TocRail 行为一致），这里不再写 hash
}

const jump = (id: string) => {
  const el = document.getElementById(id)
  if (!el) return
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
}

const toTop = () => {
  scroller?.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

onMounted(() => {
  scroller = document.querySelector('main[data-scroll-root]')
  collect()
  scroller?.addEventListener('scroll', onScroll, { passive: true })
  mo = new MutationObserver(() => collect())
  const article = document.querySelector('main[data-scroll-root]')
  if (article) mo.observe(article, { childList: true, subtree: true })
})

onBeforeUnmount(() => {
  scroller?.removeEventListener('scroll', onScroll)
  mo?.disconnect()
})

// 换篇时重算（正文是异步渲染的，两帧后再读一次）
watch(() => route.fullPath, async () => {
  await nextTick()
  collect()
  await new Promise<void>((r) => requestAnimationFrame(() => r()))
  collect()
})
</script>

<template>
  <aside
    v-if="isDetail"
    data-inspector
    class="hidden xl:flex w-[268px] shrink-0 h-full border-l border-line bg-surface/60 flex-col"
  >
    <div class="px-3.5 h-11 flex items-center gap-2 border-b border-line shrink-0">
      <ListTree :size="14" class="text-ink-3" />
      <span class="text-ds-xs font-semibold text-ink-2 tracking-wide">本页大纲</span>
      <span class="ml-auto text-2xs text-ink-3 font-mono">{{ Math.round(progress * 100) }}%</span>
    </div>

    <div class="h-0.5 bg-line shrink-0">
      <div class="h-full bg-accent transition-[width] duration-base" :style="{ width: (progress * 100) + '%' }"></div>
    </div>

    <nav class="flex-1 min-h-0 overflow-y-auto py-2" aria-label="本页大纲">
      <p v-if="!headings.length" class="px-3.5 py-3 text-ds-xs text-ink-3">这篇没有二级以上标题。</p>
      <button
        v-for="h in headings"
        :key="h.id"
        type="button"
        class="w-full text-left px-3.5 py-1.5 text-ds-xs leading-snug transition-colors duration-micro border-l-2"
        :class="[
          h.level === 3 ? 'pl-6' : '',
          activeId === h.id
            ? 'border-accent text-accent-text bg-[var(--accent-soft)]'
            : 'border-transparent text-ink-2 hover:text-ink hover:bg-surface-2'
        ]"
        @click="jump(h.id)"
      >
        <Hash v-if="h.level === 3" :size="10" class="inline -mt-0.5 mr-1 opacity-50" />
        {{ h.text }}
      </button>
    </nav>

    <div class="p-2 border-t border-line shrink-0">
      <button
        type="button"
        class="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-ctl text-ds-xs text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors duration-micro"
        @click="toTop"
      >
        <ArrowUp :size="13" /> 回到顶部
      </button>
    </div>
  </aside>
</template>
