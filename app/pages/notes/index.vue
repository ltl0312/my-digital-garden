<script setup lang="ts">
import { Search, X, LayoutList, Rows3 } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const { isWorkbench, isImmersive } = useAppVersion()
const { isNarrow } = useViewport()
const { openNoteSheet, notesRev } = useNoteActions()

/** 工作台桌面三栏模式中栏已经持有列表，本页不重复拉数 */
const showWorkbenchPlaceholder = computed(() => isWorkbench.value && !isImmersive.value && !isNarrow.value)

const {
  list,
  error: loadError,
  firstLoad,
  refreshing,
  reload: loadNotes,
  page,
  q: activeQ,
  tag: activeTag,
  dir: activeDir,
  sort,
  health: activeHealth
} = useNoteList({
  pageSize: 20,
  enabled: () => !showWorkbenchPlaceholder.value
})

const searchInput = ref(activeQ.value)
watch(activeQ, (v) => { searchInput.value = v })

if (!showWorkbenchPlaceholder.value) {
  await loadNotes()
}
watch(showWorkbenchPlaceholder, (placeholder) => {
  if (!placeholder && !list.value) void loadNotes()
})
watch(notesRev, () => {
  if (!showWorkbenchPlaceholder.value) void loadNotes()
})

const { density, setDensity } = useNoteDensity()

const updateQuery = (patch: Record<string, string | undefined>) => {
  const next: Record<string, any> = { ...route.query, ...patch }
  for (const k of Object.keys(next)) {
    if (next[k] === undefined || next[k] === '') delete next[k]
  }
  router.push({ query: next })
}

const submitSearch = () => updateQuery({ q: searchInput.value.trim() || undefined, page: undefined })
const clearSearch = () => {
  searchInput.value = ''
  updateQuery({ q: undefined, page: undefined })
}

const HEALTH_LABEL: Record<'isolated' | 'linked', string> = {
  isolated: '孤立笔记',
  linked: '双向链接'
}

const activeFilters = computed(() => {
  const out: { key: 'q' | 'tag' | 'dir' | 'health'; label: string; value: string }[] = []
  if (activeQ.value) out.push({ key: 'q', label: '搜索', value: activeQ.value })
  if (activeTag.value) out.push({ key: 'tag', label: '标签', value: `#${activeTag.value}` })
  if (activeDir.value) out.push({ key: 'dir', label: '目录', value: activeDir.value.split('/').pop() || activeDir.value })
  if (activeHealth.value) out.push({ key: 'health', label: '', value: HEALTH_LABEL[activeHealth.value] })
  return out
})

const removeFilter = (key: 'q' | 'tag' | 'dir' | 'health') => {
  if (key === 'q') searchInput.value = ''
  updateQuery({ [key]: undefined, page: undefined })
}

const clearAll = () => {
  searchInput.value = ''
  updateQuery({ q: undefined, tag: undefined, dir: undefined, health: undefined, page: undefined })
}

const sortOptions = [
  { key: 'updated', label: '最近更新' },
  { key: 'title', label: '标题' },
  { key: 'reading', label: '阅读时长' }
]

const emptyReason = computed(() => {
  if (activeHealth.value === 'isolated') return '没有孤立笔记 —— 每一篇都至少连着一条入链或出链。'
  if (activeHealth.value === 'linked') return '没有带链接的笔记 —— 目前还没有笔记之间建立双链。'
  if (activeQ.value && activeTag.value) return '当前同时按关键词与标签筛选，两者都需命中。'
  if (activeQ.value) return '没有笔记同时命中该关键词（标题或正文）。'
  if (activeTag.value) return `没有笔记带 #${activeTag.value} 标签。`
  if (activeDir.value) return '该目录下暂时还没有笔记。'
  return 'vault 里还没有已发布的笔记。'
})

useHead({ title: '全部笔记 · 拾光' })
</script>

<template>
  <!-- 工作台宽屏：列表已在左侧中栏常驻，右栏给简洁引导 -->
  <div
    v-if="showWorkbenchPlaceholder"
    class="h-full min-h-[60vh] flex items-center justify-center px-6"
    data-wb-page-hint
  >
    <div class="text-center max-w-sm space-y-2">
      <h1 class="text-ds-lg font-semibold text-ink">从中间列表选择一篇笔记</h1>
      <p class="text-ds-sm text-ink-3 leading-summary">
        单击即预览，可用 <kbd class="px-1.5 py-0.5 rounded-xs border border-line font-mono text-ds-xs">j</kbd> /
        <kbd class="px-1.5 py-0.5 rounded-xs border border-line font-mono text-ds-xs">k</kbd> 连续阅览，或按
        <kbd class="px-1.5 py-0.5 rounded-xs border border-line font-mono text-ds-xs">⌘K</kbd> 全站搜索。
      </p>
    </div>
  </div>

  <!-- 统一笔记列表视图（单一 DOM，零重复挂载） -->
  <div v-else class="max-w-[880px] mx-auto px-4 sm:px-6 py-8">
    <header class="mb-6">
      <div class="flex items-baseline justify-between gap-3 mb-4">
        <h1 class="text-ds-2xl font-bold tracking-tight text-ink">全部笔记</h1>
        <span v-if="list" class="text-ds-xs text-ink-3 font-mono tabular-nums">{{ list.total }} 篇</span>
      </div>

      <!-- 工具栏：页内搜索 + 排序 + 密度切换 -->
      <div class="flex flex-wrap items-center gap-2.5">
        <form class="relative flex-1 min-w-[220px]" role="search" @submit.prevent="submitSearch">
          <Search class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none" aria-hidden="true" />
          <input
            v-model="searchInput"
            type="text"
            enterkeyhint="search"
            placeholder="搜索标题或正文…"
            aria-label="搜索标题或正文"
            class="w-full h-9 pl-9 pr-9 rounded-ctl bg-surface-2 border border-line-strong text-ds-sm text-ink placeholder-ink-3 focus:border-[color:var(--accent-60)] transition-colors duration-micro"
          />
          <button
            v-if="searchInput"
            type="button"
            class="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-3"
            aria-label="清空搜索"
            @click="clearSearch"
          ><X class="w-3.5 h-3.5" /></button>
        </form>

        <div class="inline-flex items-center h-9 rounded-ctl border border-line bg-surface-2 p-0.5" role="group" aria-label="排序方式">
          <button
            v-for="o in sortOptions"
            :key="o.key"
            type="button"
            class="px-2.5 h-full rounded-xs text-ds-xs transition-colors duration-micro"
            :class="sort === o.key ? 'bg-accent text-[var(--accent-ink)] font-semibold' : 'text-ink-2 hover:bg-surface-3'"
            :aria-pressed="sort === o.key"
            @click="updateQuery({ sort: o.key === 'updated' ? undefined : o.key, page: undefined })"
          >{{ o.label }}</button>
        </div>

        <div class="inline-flex items-center h-9 rounded-ctl border border-line bg-surface-2 p-0.5" role="group" aria-label="列表密度">
          <button
            type="button"
            class="w-8 h-full rounded-xs flex items-center justify-center transition-colors duration-micro"
            :class="density === 'standard' ? 'bg-accent text-[var(--accent-ink)]' : 'text-ink-2 hover:bg-surface-3'"
            title="标准密度"
            aria-label="标准密度"
            :aria-pressed="density === 'standard'"
            @click="setDensity('standard')"
          ><LayoutList class="w-4 h-4" /></button>
          <button
            type="button"
            class="w-8 h-full rounded-xs flex items-center justify-center transition-colors duration-micro"
            :class="density === 'compact' ? 'bg-accent text-[var(--accent-ink)]' : 'text-ink-2 hover:bg-surface-3'"
            title="紧凑密度"
            aria-label="紧凑密度"
            :aria-pressed="density === 'compact'"
            @click="setDensity('compact')"
          ><Rows3 class="w-4 h-4" /></button>
        </div>
      </div>

      <!-- 活动筛选芯片 -->
      <div v-if="activeFilters.length" class="flex flex-wrap items-center gap-2 mt-3">
        <span class="text-ds-xs text-ink-3">已筛选</span>
        <button
          v-for="f in activeFilters"
          :key="f.key"
          type="button"
          class="inline-flex items-center gap-1 h-7 px-2.5 rounded-pill border border-[color:var(--accent-40)] bg-accent-soft text-accent-text text-ds-xs font-medium"
          :aria-label="`清除筛选 ${f.value}`"
          @click="removeFilter(f.key)"
        >
          <span v-if="f.label" class="opacity-75">{{ f.label }}:</span>
          <span>{{ f.value }}</span>
          <X class="w-3 h-3" aria-hidden="true" />
        </button>
        <button
          v-if="activeFilters.length > 1"
          type="button"
          class="text-ds-xs text-ink-3 hover:text-ink underline underline-offset-2"
          @click="clearAll"
        >全部清除</button>
      </div>
    </header>

    <!-- 2px 刷新进度槽 -->
    <div class="h-[2px] mb-3" aria-hidden="true">
      <div v-if="refreshing" class="h-full rounded-full bg-accent animate-pulse" />
    </div>

    <NoteListSkeleton v-if="firstLoad" :count="8" />

    <EmptyState
      v-else-if="loadError"
      variant="error"
      title="加载笔记列表失败"
      reason="请求未成功返回，请检查网络或稍后重试。"
      @retry="loadNotes()"
    />

    <template v-else-if="list?.notes?.length">
      <ul class="space-y-1.5" :aria-busy="refreshing">
        <li v-for="note in list.notes" :key="note.slug">
          <NoteRow
            :note="note"
            :compact="density === 'compact'"
            :highlight="activeQ"
            actions
            @longpress="openNoteSheet"
          />
        </li>
      </ul>

      <div v-if="list.totalPages > 1" class="mt-8">
        <Pagination
          :page="page"
          :total-pages="list.totalPages"
          @change="(p: number) => updateQuery({ page: p > 1 ? String(p) : undefined })"
        />
      </div>
    </template>

    <EmptyState
      v-else
      title="没有找到匹配的笔记"
      :reason="emptyReason"
      :action-text="activeFilters.length ? '清除筛选' : undefined"
      @action="clearAll"
    />
  </div>
</template>
