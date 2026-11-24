<script setup lang="ts">
import { Clock, Loader2, RotateCw, Tag, X, ArrowDown, ArrowUp } from 'lucide-vue-next'

/**
 * 方案 B（v2-editorial）的列表：**按时间分段的杂志目录**。
 *
 * 与 A 的结构差异（不是换色）：
 *   · A 是紧凑的单行结果（标题一行 + 摘要一行，行高压到 60px 上下，带勾选框与键盘 j/k）；
 *   · B 没有勾选框、没有检索框、没有密度开关 —— 它按「今天 / 昨天 / 本周 / 本月 / 更早」分段，
 *     每篇是一个宽字距的大标题 + 两三行摘要 + 一行元信息的杂志条目，段与段之间留大块呼吸空间。
 *   · 检索只在顶栏（⌘K）。列表里若带着 `q` / `tag` 筛选，就把筛选条件做成可摘除的芯片。
 */
interface BRow {
  slug: string
  title: string
  summary?: string | null
  tags?: (string | { tag?: { name?: string } })[] | null
  readingTime?: number | null
  updatedAt?: string | Date
  dir?: string | null
}

const props = withDefaults(defineProps<{
  list?: { notes?: BRow[]; total?: number; totalPages?: number } | null
  firstLoad?: boolean
  refreshing?: boolean
  sort?: string
  q?: string
  tag?: string
  dir?: string
  page?: number
}>(), { page: 1 })

const emit = defineEmits<{
  (e: 'update', patch: Record<string, unknown>): void
  (e: 'retry'): void
}>()

const items = computed<BRow[]>(() => props.list?.notes || [])
const total = computed(() => props.list?.total ?? items.value.length)
const hasMore = computed(() => items.value.length < total.value)

const noteHref = (slug: string) => `/notes/${slug.split('/').map(encodeURIComponent).join('/')}`
const dirOf = (row: BRow) => {
  if (row.dir) return row.dir
  const segs = String(row.slug || '').split('/').filter(Boolean)
  return segs.slice(0, -1).join(' / ')
}
const minsOf = (row: BRow) => row.readingTime || Math.max(1, Math.round(Number((row as any).content?.length || 0) / 400))

const dayKey = (row: BRow) => {
  const raw = row.updatedAt
  const d = raw ? new Date(raw) : null
  if (!d || Number.isNaN(d.getTime())) return '更早'
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const t = d.getTime()
  if (t >= startOfToday) return '今天'
  if (t >= startOfToday - 86400000) return '昨天'
  if (t >= startOfToday - 6 * 86400000) return '本周'
  if (t >= startOfToday - 29 * 86400000) return '本月'
  return '更早'
}
const ORDER = ['今天', '昨天', '本周', '本月', '更早']

/** 分段：保持传入顺序（既有的 sort），同段内按原有次序 —— 不重排，避免与「最近更新」排序打架 */
const groups = computed(() => {
  const buckets = new Map<string, BRow[]>()
  for (const row of items.value) {
    const key = dayKey(row)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(row)
  }
  return ORDER.filter(k => buckets.has(k)).map(k => ({ key: k, rows: buckets.get(k)! }))
})

/** 接口的 tags 是 `{ tag: { name } }[]`，也可能是裸字符串：两种都收 */
const tagNames = (row: BRow): string[] => (row.tags || [])
  .map(t => typeof t === 'string' ? t : String((t as any)?.tag?.name || ''))
  .filter(Boolean)
const dateText = (row: BRow) => {
  const raw = row.updatedAt
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })
}
const clearTag = () => emit('update', { tag: undefined, page: undefined })
const clearQuery = () => emit('update', { q: undefined, page: undefined })
const loadMore = () => { if (hasMore.value && !props.refreshing) emit('update', { page: (props.page || 1) + 1 }) }
const backToFirst = () => emit('update', { page: undefined })
/**
 * B 的「继续往下读」是**真分页**（列表整页替换），不是无限累积：
 * 以前按钮上写「还有 {{ total - items.length }} 篇」，点了之后这个数字几乎不变，
 * 于是「明明还有两千篇却像卡住了」。改成第几页 / 共几页，并给一条回第一页的路。
 */
const totalPages = computed(() => Math.max(1, props.list?.totalPages ?? 1))
const currentPage = computed(() => props.page || 1)
</script>

<template>
  <section data-ed-list class="ed-list-root">
    <div class="ed-list-column">
      <header class="ed-list-head">
        <div>
          <p class="ed-kicker-lg">{{ dir || 'Garden Vault' }}</p>
          <h1 class="ed-list-title">全部笔记</h1>
          <p class="ed-list-sub">{{ total }} 篇 · 按{{ sort === 'title' ? '标题' : sort === 'reading' ? '阅读时长' : '最近更新' }}排列</p>
        </div>
        <div class="ed-list-chips">
          <button v-if="tag" type="button" class="ed-chip" @click="clearTag"><Tag :size="12" />#{{ tag }}<X :size="12" /></button>
          <button v-if="q" type="button" class="ed-chip" @click="clearQuery">检索：{{ q }}<X :size="12" /></button>
          <button type="button" class="ed-btn ed-btn-ghost" :disabled="refreshing" title="刷新" @click="emit('retry')">
            <RotateCw :size="14" :class="{ 'ed-spin': refreshing }" />
          </button>
        </div>
      </header>

      <!-- 首屏骨架：杂志条目高度，避免加载完的跳动 -->
      <div v-if="firstLoad" class="ed-skel-wrap" aria-hidden="true">
        <div v-for="i in 4" :key="i" class="ed-skel"></div>
      </div>

      <div v-else-if="!items.length" class="ed-empty" data-ed-empty>
        <p class="ed-empty-title">这里还没有笔记</p>
        <p class="ed-empty-sub">{{ q ? '试试更短的关键词，或用 ⌘K 在正文里检索。' : '按 ⌘K 搜索，或从顶栏「+」新建一篇。' }}</p>
      </div>

      <template v-else>
        <section v-for="g in groups" :key="g.key" class="ed-group" :data-ed-group="g.key">
          <div class="ed-group-head">
            <span class="ed-group-label">{{ g.key }}</span>
            <span class="ed-group-rule" aria-hidden="true"></span>
            <span class="ed-group-count">{{ g.rows.length }}</span>
          </div>
          <ul class="ed-entries">
            <li v-for="row in g.rows" :key="row.slug" class="ed-entry">
              <a :href="noteHref(row.slug)" class="ed-entry-link" data-ed-row>
                <h2 class="ed-entry-title">{{ row.title }}</h2>
                <p v-if="row.summary" class="ed-entry-summary">{{ row.summary }}</p>
                <div class="ed-entry-meta">
                  <span v-if="dirOf(row)" class="ed-entry-dir">{{ dirOf(row) }}</span>
                  <span class="ed-entry-item"><Clock :size="12" />{{ minsOf(row) }} 分钟</span>
                  <span v-if="dateText(row)" class="ed-entry-item">{{ dateText(row) }}</span>
                  <span v-for="t in tagNames(row).slice(0, 3)" :key="t" class="ed-entry-tag">#{{ t }}</span>
                </div>
              </a>
            </li>
          </ul>
        </section>

        <div v-if="hasMore || currentPage > 1" class="ed-more">
          <button v-if="currentPage > 1" type="button" class="ed-btn ed-btn-ghost" :disabled="refreshing" @click="backToFirst">
            <ArrowUp :size="14" />回到第一页
          </button>
          <button v-if="hasMore" type="button" class="ed-btn ed-btn-ghost" :disabled="refreshing" @click="loadMore">
            <Loader2 v-if="refreshing" :size="14" class="ed-spin" /><ArrowDown v-else :size="14" />
            {{ refreshing ? '加载中…' : `继续往下读（第 ${currentPage + 1} / ${totalPages} 页）` }}
          </button>
        </div>
      </template>
    </div>
  </section>
</template>

<style>
.ed-list-root { padding: 0 18px calc(64px + env(safe-area-inset-bottom)); }
.ed-list-column { width: 100%; max-width: var(--ed-measure, 736px); margin: 0 auto; }
.ed-list-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding: 26px 0 18px; }
.ed-list-title { font-size: clamp(26px, 3.2vw, 32px); line-height: 1.2; font-weight: 700; letter-spacing: -0.015em; color: var(--ink); }
.ed-list-sub { margin-top: 8px; font-size: 12px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.ed-list-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.ed-chip { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 999px; font-size: 11px; color: var(--ink-2); background: var(--surface-2); border: 1px solid var(--line); transition: color 160ms var(--ed-ease, cubic-bezier(.22,1,.36,1)), background 160ms var(--ed-ease); }
.ed-chip:hover { color: var(--ink); background: var(--surface-3, var(--surface-2)); }
.ed-btn { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border-radius: var(--ed-radius-sm, 10px); font-size: 12px; color: var(--ink-2); background: transparent; border: 1px solid transparent; transition: background 200ms var(--ed-ease, cubic-bezier(.22,1,.36,1)), border-color 200ms var(--ed-ease); }
.ed-btn-ghost:hover { background: var(--surface-2); border-color: var(--line); color: var(--ink); }
.ed-btn:disabled { opacity: .55; }

/* 时间分段：段标题 + 一条淡分割线，制造杂志目录的节奏 */
.ed-group { margin-bottom: 30px; }
.ed-group-head { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
.ed-group-label { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: var(--ink-3); flex: none; }
.ed-group-rule { flex: 1; height: 1px; background: color-mix(in srgb, var(--line) 70%, transparent); }
.ed-group-count { font-size: 11px; color: var(--ink-3); font-variant-numeric: tabular-nums; flex: none; }
.ed-entries { display: grid; }
.ed-entry { border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
.ed-entry:first-child { border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent); }
.ed-entry-link { display: block; padding: 18px 10px 17px; border-radius: var(--ed-radius-sm, 10px); transition: background 200ms var(--ed-ease, cubic-bezier(.22,1,.36,1)), transform 200ms var(--ed-ease); }
.ed-entry-link:hover { background: color-mix(in srgb, var(--surface-2) 70%, transparent); }
.ed-entry-link:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.ed-entry-title { font-size: 18px; line-height: 1.45; font-weight: 650; letter-spacing: -0.01em; color: var(--ink); }
.ed-entry-summary { margin-top: 7px; font-size: 13.5px; line-height: 1.75; color: var(--ink-3); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ed-entry-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: 11px; font-size: 11px; color: var(--ink-3); }
.ed-entry-dir { font-family: var(--font-mono, ui-monospace, monospace); font-size: 10.5px; }
.ed-entry-item { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; }
.ed-entry-tag { padding: 1px 7px; border-radius: 999px; background: var(--surface-2); color: var(--ink-3); }

.ed-more { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; padding: 8px 0 4px; }
.ed-skel-wrap { display: grid; gap: 18px; padding-top: 8px; }
.ed-skel { height: 76px; border-radius: var(--ed-radius, 14px); background: linear-gradient(90deg, var(--surface-2), color-mix(in srgb, var(--surface-2) 55%, transparent), var(--surface-2)); background-size: 200% 100%; animation: ed-shimmer 1.4s ease-in-out infinite; }
.ed-empty { padding: 60px 0; text-align: center; }
.ed-empty-title { font-size: 17px; font-weight: 600; color: var(--ink-2); }
.ed-empty-sub { margin-top: 8px; font-size: 13px; color: var(--ink-3); }
.ed-spin { animation: ed-spin 900ms linear infinite; }
@keyframes ed-shimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }
@keyframes ed-spin { to { transform: rotate(360deg) } }

@media (max-width: 639px) {
  .ed-list-root { padding-inline: 14px; }
  .ed-list-head { flex-direction: column; align-items: flex-start; gap: 10px; padding-top: 18px; }
  .ed-list-chips { justify-content: flex-start; }
  .ed-entry-title { font-size: 16.5px; }
  .ed-entry-summary { font-size: 13px; }
}
@media (prefers-reduced-motion: reduce) {
  .ed-entry-link, .ed-chip, .ed-btn { transition-duration: .01ms !important; }
  .ed-skel, .ed-spin { animation-duration: .01ms !important; }
}
</style>
