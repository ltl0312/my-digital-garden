<script setup lang="ts">
import { useVirtualizer } from '@tanstack/vue-virtual'
import { Loader2, RefreshCw, Rows3, Rows4, Tag, X } from 'lucide-vue-next'
import { labelOfFacet, type FacetAxis } from '~/composables/useActiveFacet'

/**
 * 工作台中栏（虚拟滚动版）：
 * 即使累积加载上千篇笔记，DOM 中仅常驻视口附近约 20 条节点，滚动保持 60fps。
 */
const props = defineProps<{
  currentSlug: string
  active: boolean
}>()

const route = useRoute()
const { density, toggleDensity } = useNoteDensity({ fallback: 'compact' })

const {
  list, firstLoad, refreshing, error: listError, reload,
  tag, dir, facetKind, facetValue, loadMore, hasMore, loadingMore
} = useNoteList({
  pageSize: 60,
  accumulate: true,
  enabled: () => props.active
})

const items = computed<any[]>(() => list.value?.notes || [])
const total = computed(() => list.value?.total ?? items.value.length)
const midEl = ref<HTMLElement | null>(null)

const rowVirtualizer = useVirtualizer(
  computed(() => ({
    count: items.value.length,
    getScrollElement: () => midEl.value,
    estimateSize: () => (density.value === 'standard' ? 62 : 40),
    overscan: 8,
  }))
)

const virtualRows = computed(() => rowVirtualizer.value.getVirtualItems())
const totalSize = computed(() => rowVirtualizer.value.getTotalSize())

const midTitle = computed(() => {
  if (facetKind.value && facetValue.value) return labelOfFacet(facetKind.value as FacetAxis, facetValue.value)
  if (dir.value) return labelOfFacet('dir', dir.value)
  if (tag.value) return `#${tag.value}`
  return '全部笔记'
})

const clearQueryKeys = (...keys: string[]) => {
  const next = { ...route.query } as Record<string, any>
  for (const k of keys) delete next[k]
  delete next.page
  void navigateTo({ path: route.path, query: next })
}

const noteHref = (slug: string) => `/notes/${slug.split('/').map(encodeURIComponent).join('/')}`
const dateText = (raw?: string) => {
  if (!raw) return ''
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

const keepActiveVisible = () => {
  const idx = items.value.findIndex((r) => r.slug === props.currentSlug)
  if (idx >= 0) rowVirtualizer.value.scrollToIndex(idx, { align: 'auto' })
}

const step = (delta: number) => {
  if (!items.value.length) return
  const idx = items.value.findIndex((r) => r.slug === props.currentSlug)
  const next = Math.min(items.value.length - 1, Math.max(0, (idx < 0 ? 0 : idx) + delta))
  const row = items.value[next]
  if (row && row.slug !== props.currentSlug) void navigateTo(noteHref(row.slug))
}

const onKeydown = (e: KeyboardEvent) => {
  if (!props.active || e.metaKey || e.ctrlKey || e.altKey) return
  const el = e.target as HTMLElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
  if (e.key === 'j') { e.preventDefault(); step(1) }
  else if (e.key === 'k') { e.preventDefault(); step(-1) }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && el?.closest('[data-wb-mid]')) {
    e.preventDefault()
    step(e.key === 'ArrowDown' ? 1 : -1)
  }
}

watch(() => props.currentSlug, keepActiveVisible)
watch(density, () => nextTick(() => rowVirtualizer.value.measure()))
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <section
    class="hidden lg:flex flex-col shrink-0 w-[300px] xl:w-[330px] border-r border-line bg-surface-2/60 min-h-0"
    aria-label="工作台笔记列表"
    data-wb-mid
  >
    <header class="h-11 px-3 border-b border-line flex items-center gap-2 shrink-0">
      <h2 class="text-ds-xs font-semibold text-ink truncate">{{ midTitle }}</h2>
      <span class="text-ds-xs font-mono text-ink-3 shrink-0">{{ items.length }}/{{ total }}</span>
      <div class="ml-auto flex items-center gap-1">
        <button
          v-if="tag"
          type="button"
          class="h-6 px-1.5 rounded-xs border border-line text-ds-xs text-ink-3 hover:text-ink inline-flex items-center gap-0.5"
          title="清除标签筛选"
          @click="clearQueryKeys('tag')"
        ><Tag :size="11" /><X :size="11" /></button>
        <button
          v-if="dir || facetKind"
          type="button"
          class="h-6 px-1.5 rounded-xs border border-line text-ds-xs text-ink-3 hover:text-ink inline-flex items-center gap-0.5"
          title="清除分类筛选"
          @click="clearQueryKeys('kind', 'value', 'dir', 'type', 'maturity', 'domain')"
        >清除</button>
        <button
          type="button"
          class="w-7 h-7 rounded-xs inline-flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-3"
          :title="density === 'compact' ? '切换为带摘要列表' : '切换为紧凑单行'"
          :aria-label="density === 'compact' ? '切换为带摘要列表' : '切换为紧凑单行'"
          @click="toggleDensity()"
        >
          <Rows4 v-if="density === 'compact'" :size="14" />
          <Rows3 v-else :size="14" />
        </button>
        <button
          type="button"
          class="w-7 h-7 rounded-xs inline-flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-3"
          title="刷新列表"
          aria-label="刷新列表"
          :disabled="refreshing"
          @click="reload()"
        >
          <RefreshCw :size="13" :class="refreshing ? 'animate-spin' : ''" />
        </button>
      </div>
    </header>

    <div ref="midEl" class="flex-1 min-h-0 overflow-y-auto p-1.5">
      <div v-if="firstLoad" class="space-y-1.5 p-1">
        <div v-for="i in 10" :key="i" class="h-10 rounded-ctl bg-surface-3 animate-pulse" />
      </div>
      <div v-else-if="listError" class="p-4 text-center text-ds-xs text-ink-3">
        <p>加载失败</p>
        <button type="button" class="mt-2 text-accent-text hover:underline" @click="reload()">重试</button>
      </div>
      <p v-else-if="!items.length" class="p-6 text-center text-ds-xs text-ink-3">当前条件下没有笔记</p>
      <template v-else>
        <div class="relative w-full" :style="{ height: `${totalSize}px` }">
          <NuxtLink
            v-for="vRow in virtualRows"
            :key="items[vRow.index]?.slug"
            :to="noteHref(items[vRow.index].slug)"
            :data-wb-active="items[vRow.index].slug === currentSlug ? '1' : '0'"
            class="absolute top-0 left-0 w-full px-2.5 py-2 rounded-ctl transition-colors duration-micro block"
            :class="items[vRow.index].slug === currentSlug
              ? 'bg-accent-soft text-accent-text font-semibold'
              : 'text-ink hover:bg-surface-3'"
            :style="{ transform: `translateY(${vRow.start}px)` }"
          >
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-ds-sm truncate">{{ items[vRow.index].title }}</span>
              <span class="text-ds-xs font-mono text-ink-3 shrink-0">{{ dateText(items[vRow.index].updatedAt) }}</span>
            </div>
            <p v-if="density === 'standard' && items[vRow.index].summary" class="mt-0.5 text-ds-xs text-ink-3 line-clamp-1 font-normal">
              {{ items[vRow.index].summary }}
            </p>
          </NuxtLink>
        </div>

        <div v-if="hasMore" class="pt-3 pb-3 text-center">
          <button
            type="button"
            class="h-8 px-3 rounded-ctl border border-line text-ds-xs text-ink-2 hover:bg-surface-3 inline-flex items-center gap-1.5"
            :disabled="loadingMore"
            @click="loadMore()"
          >
            <Loader2 v-if="loadingMore" :size="12" class="animate-spin" />
            {{ loadingMore ? '加载中…' : '加载更多' }}
          </button>
        </div>
      </template>
    </div>

    <footer class="h-8 px-3 border-t border-line text-ds-xs text-ink-3 flex items-center justify-between shrink-0 font-mono">
      <span>j / k 切篇</span>
      <span>⌘K 搜索</span>
    </footer>
  </section>
</template>
