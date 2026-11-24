<script setup lang="ts">
import { ChevronRight, Check, Loader2, Tag, Sprout, X } from 'lucide-vue-next'

/**
 * V2 笔记列表（组件名 V2NoteList）
 *
 * 与 V1 列表（app/pages/notes/index.vue 的 v-else 分支）的差别，全部是交互层的：
 *   1. 检索只有一处：顶栏 OmniBar（⌘K）。列表区不再摆第二个长条搜索框，
 *      只保留轻量排序（最近更新/标题/阅读时长）与「标签/检索词」清除芯片。
 *   2. **无限滚动**取代页码：滚到底自动续页，`?page=` 仍然可解析（深链不破）。
 *   3. **键盘**：j/k 移动、Enter 打开、x 多选、Esc 取消。
 *   4. **多选批量**：勾选后底部浮动条可批量改成熟度（复用 PATCH /api/vault/notes/<slug>）。
 *   5. 密度控件消失（V1 保留）——改为按视口自动（窄屏紧凑）。
 *
 * 数据来源：page 已经把首屏 list（SSR）传进来，这里只负责"续页"与"过滤视图"，
 * 因此 V2 的首屏不会比 V1 多一次请求。
 */
// 只描述自己真正读到/渲染的字段，并允许接口多给（summary 可能是 null，
// tags 可能是对象数组）—— 结构和 /api/notes 的真实返回对齐，不逼调用方做断言。
type NoteRowData = {
  slug: string
  title: string
  dir?: string | null
  summary?: string | null
  snippet?: string | null
  tags?: (string | { name?: string | null } | { tag?: { name?: string | null } | null })[] | null
  maturity?: string
  readingTime?: number | null
  updatedAt?: string | Date
}
const props = defineProps<{
  list: { notes: NoteRowData[]; total: number; totalPages: number } | null
  firstLoad: boolean
  refreshing: boolean
  sort: string
  q: string
  tag: string
  dir: string
  health: string
  density: 'standard' | 'compact'
  /** 键盘游标是否启用：列表被 v-show 隐藏时仍然挂载，若不关掉它会在 C/B 模式下继续 preventDefault 掉 ↑↓ */
  keyboard?: boolean
}>()
const emit = defineEmits<{
  (e: 'update', patch: Record<string, string | undefined>): void
  (e: 'retry'): void
}>()

const route = useRoute()
// F2 修复：列表滚动位置按 path+query 记住，从详情返回时回到原位（V1 会回到顶部）
const mem = useScrollMemory('notes-v2')
const scrollKey = mem.keyOf()
const { push } = useToast()
const { isNarrow } = useViewport()
const { isV2 } = useAppVersion()


// ---- 续页 ----------------------------------------------------------------
const extra = ref<NoteRowData[]>([])
const loadingMore = ref(false)
const exhausted = ref(false)
const sentinel = ref<HTMLElement | null>(null)
let io: IntersectionObserver | null = null
let nextPage = 2
let requestGeneration = 0

watch(() => [props.q, props.tag, props.dir, props.health, props.sort], () => {
  requestGeneration += 1
  extra.value = []
  nextPage = 2
  exhausted.value = false
  loadingMore.value = false
})

const buildQuery = (page: number) => {
  const p: Record<string, string> = { page: String(page), pageSize: '20' }
  if (props.q) p.q = props.q
  if (props.tag) p.tag = props.tag
  if (props.dir) p.dir = props.dir
  if (props.health) p.health = props.health
  if (props.sort) p.sort = props.sort
  return p
}

const loadMore = async () => {
  if (loadingMore.value || exhausted.value || !props.list) return
  const generation = requestGeneration
  const page = nextPage
  loadingMore.value = true
  try {
    const res = await $fetch<{ notes: NoteRowData[]; totalPages: number }>('/api/notes', { query: buildQuery(page) })
    if (generation !== requestGeneration) return
    const rows = res.notes || []
    const seen = new Set([...(props.list?.notes || []), ...extra.value].map((n) => n.slug))
    extra.value.push(...rows.filter((r) => !seen.has(r.slug)))
    if (page >= (res.totalPages || 1) || !rows.length) exhausted.value = true
    nextPage = page + 1
  } catch {
    if (generation === requestGeneration) exhausted.value = true
  } finally {
    if (generation === requestGeneration) loadingMore.value = false
  }
}

/** /api/notes 的 tags 有三种历史形状（裸字符串 / {name} / {tag:{name}}），统一取名字 */
const tagName = (t: string | { name?: string | null } | { tag?: { name?: string | null } | null }) =>
  typeof t === 'string' ? t : (('tag' in t && t.tag?.name) || ('name' in t && t.name) || '')

const rows = computed(() => [...(props.list?.notes || []), ...extra.value])

let unbindScroll: (() => void) | null = null

onMounted(async () => {
  // 索引不在挂载时建：2107 条 flatten 落在空闲帧里会和滚动抢主线程（实测 98ms 长任务）。
  // 改成「第一次碰到搜索框」时再建，滚动路径上就不再出现这条长任务。
  const scroller = document.querySelector<HTMLElement>('main[data-scroll-root]')
  // 解绑必须注册：main[data-scroll-root] 是骨架里的常驻节点，不跨路由销毁。
  // 漏掉这一步，离开列表页时监听还在，详情页把 scrollTop 归零就会把记忆改写成 0。
  unbindScroll = mem.attach(scroller, scrollKey)
  // 只恢复一次。注意不能只在 onMounted 里判断：从详情页返回时列表数据是重新取的，
  // 挂载这一刻 rows 还是空的（渲染出来的是骨架），这时写过 scrollTop 会被 clamp 成 0。
  // 所以交给下面那个「行数第一次非空」的 watcher 去写。
  if (rows.value.length) await mem.restore(scroller, scrollKey)
  if (!sentinel.value) return
  io = new IntersectionObserver((ents) => {
    if (ents.some((e) => e.isIntersecting)) void loadMore()
  }, { rootMargin: '320px' })
  io.observe(sentinel.value)
})
// 首屏数据（或返回后重新取到的数据）第一次落地时再恢复滚动位置，只做一次。
let scrollRestored = false
watch(
  () => rows.value.length,
  async (n) => {
    // immediate 会在 SSR 也跑一次：服务端没有 document，必须早退。
    if (import.meta.server || scrollRestored || !n) return
    scrollRestored = true
    const scroller = document.querySelector<HTMLElement>('main[data-scroll-root]')
    if (scroller) await mem.restore(scroller, scrollKey)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  io?.disconnect()
  unbindScroll?.()
  unbindScroll = null
})

// ---- 键盘与多选 ----------------------------------------------------------
const cursor = ref(0)
const picked = ref<Set<string>>(new Set())
const visibleRows = computed(() => rows.value)

watch(visibleRows, () => { cursor.value = 0 })

const notePath = (slug: string) => `/notes/${slug.split('/').map(encodeURIComponent).join('/')}`
const open = (slug: string) => navigateTo(notePath(slug))

// 悬停/键盘移到某一行时就把「路由分包 + 正文数据」一起预热：
// 列表→详情那 600~700ms 里，大头是详情页 chunk 的下载和一次正文请求，
// 这些都可以在用户「正在看这一行」的时间里发出去（用户真正点击前拿到）。
const warmed = new Set<string>()
let warmTimer: ReturnType<typeof setTimeout> | null = null
const warm = (slug: string) => {
  if (!slug || warmed.has(slug)) return
  if (warmTimer) clearTimeout(warmTimer)
  warmTimer = setTimeout(() => {
    warmed.add(slug)
    const path = notePath(slug)
    void $fetch(`/api/notes/${slug.split('/').map(encodeURIComponent).join('/')}`).catch(() => {})
    try {
      const resolved = useRouter().resolve(path)
      for (const m of resolved.matched) {
        const comp = (m.components?.default ?? null) as unknown
        if (typeof comp === 'function') void (comp as () => Promise<unknown>)().catch(() => {})
      }
    } catch {
      // 预热失败不影响正常点击（点击时仍会自己加载）
    }
  }, 90)
}
const warmFromCursor = () => {
  const row = visibleRows.value[cursor.value]
  if (row) warm(row.slug)
}
watch(cursor, warmFromCursor)

const togglePick = (slug: string) => {
  const s = new Set(picked.value)
  if (s.has(slug)) s.delete(slug); else s.add(slug)
  picked.value = s
}

const onKey = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  const row = visibleRows.value[cursor.value]
  if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); cursor.value = Math.min(cursor.value + 1, visibleRows.value.length - 1) }
  else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); cursor.value = Math.max(cursor.value - 1, 0) }
  else if (e.key === 'Enter' && row) { e.preventDefault(); open(row.slug) }
  else if (e.key === 'x' && row) { e.preventDefault(); togglePick(row.slug) }
  else if (e.key === 'Escape') picked.value = new Set()
}
let keyListenerActive = false
const bindKeyListener = () => {
  if (!keyListenerActive && isV2.value && props.keyboard !== false) {
    window.addEventListener('keydown', onKey)
    keyListenerActive = true
  }
}
const unbindKeyListener = () => {
  if (keyListenerActive) {
    window.removeEventListener('keydown', onKey)
    keyListenerActive = false
  }
}
onMounted(bindKeyListener)
onActivated(bindKeyListener)
onDeactivated(unbindKeyListener)
onBeforeUnmount(unbindKeyListener)
watch(isV2, active => active ? bindKeyListener() : unbindKeyListener())
watch(() => props.keyboard, on => on === false ? unbindKeyListener() : bindKeyListener())

// 滚动到光标行：键盘移动时把选中行带进视口
watch(cursor, async (i) => {
  await nextTick()
  document.querySelector(`[data-v2-row="${i}"]`)?.scrollIntoView({ block: 'nearest' })
})

// ---- 批量改成熟度 --------------------------------------------------------
const MATURITY = [
  { key: 'SEEDLING', label: '幼苗' },
  { key: 'GROWING', label: '生长' },
  { key: 'EVERGREEN', label: '常青' }
]
const maturityLabel = (m: unknown) => MATURITY.find((x) => x.key === String(m).toUpperCase())?.label ?? String(m)
const batchBusy = ref(false)
const setMaturity = async (maturity: string) => {
  if (!picked.value.size || batchBusy.value) return
  batchBusy.value = true
  const list = [...picked.value]
  try {
    for (const slug of list) {
      await $fetch(`/api/vault/notes/${slug.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'PATCH',
        body: { maturity }
      })
    }
    push('success', `已把 ${list.length} 篇设为「${MATURITY.find((m) => m.key === maturity)?.label}」`)
    picked.value = new Set()
    await refreshNuxtData(['vault-tree', 'notes-recent'])
    emit('retry')
  } catch {
    push('error', '批量修改失败，已停止；成功的部分已生效')
  } finally {
    batchBusy.value = false
  }
}

// 轻量排序项（与 V1 同一组语义，不引入第三种排序）
const sortOptions = [
  { key: 'updated', label: '最近更新' },
  { key: 'title', label: '标题' },
  { key: 'reading', label: '阅读时长' }
]
const compact = computed(() => props.density === 'compact' || isNarrow.value)
const selectedCount = computed(() => picked.value.size)
</script>

<template>
  <div class="v2-list w-full" :class="compact ? 'px-3 sm:px-5' : 'px-4 sm:px-6'">
    <div class="max-w-[920px] mx-auto py-5 sm:py-7">
      <header class="mb-4">
        <div class="flex items-baseline justify-between gap-3">
          <h1 class="text-ds-2xl font-bold tracking-tight text-ink">全部笔记</h1>
          <span class="text-ds-xs text-ink-3 font-mono">
            {{ list ? `${list.total} 篇` : '—' }}
          </span>
        </div>

        <!-- 轻量排序 / 标签筛选：检索归顶栏 OmniBar（⌘K），这里不再摆第二个长条搜索框 -->
        <div class="mt-2 flex items-center gap-2 flex-wrap" data-v2-toolbar>
          <div class="flex items-center gap-0.5" role="group" aria-label="排序">
            <button
              v-for="o in sortOptions"
              :key="o.key"
              type="button"
              data-v2-sort
              class="h-7 px-2 rounded-ctl text-ds-xs transition-colors duration-micro"
              :class="(sort || 'updated') === o.key ? 'bg-surface-3 text-ink font-semibold' : 'text-ink-3 hover:text-ink hover:bg-surface-2'"
              :aria-pressed="(sort || 'updated') === o.key"
              @click="emit('update', { sort: o.key === 'updated' ? undefined : o.key, page: undefined })"
            >{{ o.label }}</button>
          </div>

          <span
            v-if="tag"
            class="inline-flex items-center gap-1 h-7 pl-2 pr-0.5 rounded-ctl border border-line text-ds-xs text-ink-2"
          >
            <Tag :size="11" />{{ tag }}
            <button
              type="button"
              class="w-6 h-6 rounded-full inline-flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-2 transition-colors duration-micro"
              aria-label="清除标签筛选"
              @click="emit('update', { tag: undefined, page: undefined })"
            ><X :size="12" /></button>
          </span>

          <span
            v-if="q"
            class="inline-flex items-center gap-1 h-7 pl-2 pr-0.5 rounded-ctl border border-line text-ds-xs text-ink-2"
          >
            <span class="truncate max-w-[12rem] sm:max-w-[18rem]">检索：{{ q }}</span>
            <button
              type="button"
              class="w-6 h-6 rounded-full inline-flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-2 transition-colors duration-micro"
              aria-label="清除检索词"
              @click="emit('update', { q: undefined, page: undefined })"
            ><X :size="12" /></button>
          </span>
        </div>
      </header>

      <!-- 顶部 2px 进度槽：与 V1 同一语义，位置不变，避免列表上下跳 -->
      <div class="h-[2px] mb-2" aria-hidden="true">
        <div v-if="refreshing" class="h-full rounded-full bg-accent animate-pulse" />
      </div>

      <div v-if="firstLoad" class="space-y-2">
        <div v-for="i in 8" :key="i" class="h-14 rounded-card bg-surface-2 animate-pulse" />
      </div>

      <ul v-else-if="visibleRows.length" class="space-y-0.5" :aria-busy="refreshing">
        <li
          v-for="(n, i) in visibleRows"
          :key="n.slug"
          :data-v2-row="i"
          class="group flex items-center gap-2 rounded-card px-2 py-1.5 transition-colors duration-micro"
          :class="[
            cursor === i ? 'bg-[var(--accent-soft)]' : 'hover:bg-surface-2',
            picked.has(n.slug) ? 'ring-1 ring-[color:var(--accent-40)]' : ''
          ]"
        >
          <button
            type="button"
            class="w-6 h-6 shrink-0 rounded-[6px] border flex items-center justify-center transition-colors duration-micro"
            :class="picked.has(n.slug)
              ? 'bg-accent border-accent text-[var(--accent-ink)]'
              : 'border-line text-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100'"
            :aria-pressed="picked.has(n.slug)"
            :aria-label="`选择 ${n.title}`"
            @click.stop="togglePick(n.slug)"
          >
            <Check :size="12" :stroke-width="3" />
          </button>

          <button
            type="button"
            class="flex-1 min-w-0 text-left py-1"
            @click="open(n.slug)"
            @mouseenter="cursor = i; warm(n.slug)"
          >
            <span class="flex items-baseline gap-2 min-w-0">
              <span class="text-ds-base text-ink line-clamp-2 sm:truncate">{{ n.title }}</span>
              <span class="hidden sm:inline text-2xs text-ink-3 font-mono truncate shrink-0 max-w-[40%]">
                <template v-if="'dir' in n">{{ n.dir || '根目录' }}</template>
              </span>
            </span>
            <span v-if="'summary' in n && n.summary" class="block text-ds-xs text-ink-3 truncate mt-0.5">{{ n.summary }}</span>
            <span v-if="'tags' in n && n.tags?.length" class="mt-1 flex items-center gap-1 flex-wrap">
              <span v-for="(t, ti) in n.tags.slice(0, 4)" :key="tagName(t) + ti" class="inline-flex items-center gap-0.5 text-2xs text-ink-3">
                <Tag :size="9" />{{ tagName(t) }}
              </span>
            </span>
          </button>

          <span v-if="'maturity' in n && n.maturity" class="shrink-0 inline-flex items-center gap-1 text-2xs text-ink-3">
            <Sprout :size="11" />{{ maturityLabel(n.maturity) }}
          </span>
          <ChevronRight :size="14" class="shrink-0 text-ink-3 opacity-0 group-hover:opacity-100 transition-opacity duration-micro" />
        </li>
      </ul>

      <div v-else class="py-16 text-center">
        <p class="text-ds-sm text-ink-2">没有命中。</p>
        <p class="mt-1 text-ds-xs text-ink-3">
          <template v-if="q">试试更短的关键词，或用 ⌘K 在正文里检索。</template>
          <template v-else>当前筛选下没有笔记。</template>
        </p>
      </div>

      <!-- 续页哨兵 + 状态 -->
      <div ref="sentinel" class="h-10 flex items-center justify-center text-ds-xs text-ink-3">
        <span v-if="loadingMore" class="inline-flex items-center gap-1.5"><Loader2 :size="13" class="animate-spin" /> 载入更多…</span>
        <span v-else-if="exhausted && rows.length" class="opacity-60">已经到底了</span>
      </div>

      <p v-if="rows.length" class="text-center text-2xs text-ink-3 pb-4">
        j / k 移动 · Enter 打开 · x 多选
      </p>
    </div>

    <!-- 批量操作条：有选中才出现 -->
    <Transition name="v2-bar">
      <div
        v-if="selectedCount"
        data-v2-selection
        class="fixed left-1/2 -translate-x-1/2 bottom-[76px] sm:bottom-6 z-40 flex items-center gap-2 px-2.5 py-2 rounded-pill border border-line bg-surface shadow-ds3"
      >
        <span class="text-ds-xs text-ink-2 pl-1.5">已选 {{ selectedCount }} 篇</span>
        <span class="w-px h-4 bg-line"></span>
        <button
          v-for="m in MATURITY"
          :key="m.key"
          class="h-8 px-2.5 rounded-pill text-ds-xs text-ink-2 hover:bg-surface-2 transition-colors duration-micro disabled:opacity-45"
          :disabled="batchBusy"
          @click="setMaturity(m.key)"
        >{{ m.label }}</button>
        <button class="h-8 px-2 rounded-pill text-ds-xs text-ink-3 hover:text-ink" @click="picked = new Set()">取消</button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.v2-bar-enter-active, .v2-bar-leave-active { transition: opacity 140ms var(--ease), transform 160ms var(--ease); }
.v2-bar-enter-from, .v2-bar-leave-to { opacity: 0; transform: translate(-50%, 8px); }
</style>
