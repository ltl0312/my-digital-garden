<script setup lang="ts">
// 分类页：**索引**与**结果**两种形态共用一条路由。
//
// 为什么这样改：原先 `/browse` 只在「带 kind+value」时成立，从手机底栏、rail、命令面板
// 点进来（全都是裸 `/browse`）必然撞上「这个分类链接不完整」的死空态 —— 导航上的「分类」
// 等于一个坑。现在无参数 = 分类索引（四个轴 + 常用标签全列出来），带参数 = 该类结果。
//
// 轴只有四个：目录（slug 前缀）/ 类型（type/* 标签）/ 成熟度（枚举）/ 领域（生效领域）。
// 它们都只是 /api/notes 的筛选参数，所以这里不新增接口，只做「轴 → 参数」的翻译与分页。
// 标签（?tag=）是正交叠加条件，可以和任意轴同时成立。
import { ArrowLeft, ArrowRight, LayoutList, Rows3, Search, X } from 'lucide-vue-next'
import { MATURITY_LABEL, UNTYPED, typeHueOf } from '#shared/note-types'

type Kind = 'dir' | 'type' | 'maturity' | 'domain'

const route = useRoute()
const router = useRouter()
const requestFetch = useRequestFetch()

const KINDS: Kind[] = ['dir', 'type', 'maturity', 'domain']
const KIND_LABEL: Record<Kind, string> = { dir: '目录', type: '类型', maturity: '成熟度', domain: '领域' }

const kind = computed<Kind | ''>(() => {
  const raw = typeof route.query.kind === 'string' ? route.query.kind : ''
  return (KINDS as string[]).includes(raw) ? (raw as Kind) : ''
})
const value = computed(() => (typeof route.query.value === 'string' ? route.query.value : ''))
const page = computed(() => Math.max(1, Number(route.query.page) || 1))
const sort = computed(() => (typeof route.query.sort === 'string' ? route.query.sort : 'updated'))
const tagOverlay = computed(() => (typeof route.query.tag === 'string' ? route.query.tag : ''))
const q = computed(() => (typeof route.query.q === 'string' ? route.query.q.trim() : ''))

/** 索引形态：没有轴也没有值 —— 这时页面负责「让你挑一个分类」，而不是报错 */
const isIndex = computed(() => !kind.value || !value.value)

/**
 * 轴 → 查询参数。四者的语义差别都在后端（/api/notes）里解释：
 *   dir     slug 前缀（目录子树）—— 首页「按目录」卡片就是二级目录路径
 *   type    `type/*` 标签取值；「未分类」= 一个 type/* 都没有
 *   maturity 枚举值（统一大写）
 *   domain  生效领域（显式 domainLevel1 或路径派生）
 */
const filterQuery = computed<Record<string, string>>(() => {
  const q_: Record<string, string> = {}
  if (!isIndex.value) {
    if (kind.value === 'maturity') q_.maturity = value.value.toUpperCase()
    else q_[kind.value] = value.value
  }
  if (tagOverlay.value) q_.tag = tagOverlay.value
  if (q.value) q_.q = q.value
  return q_
})

// 标题色点：成熟度直接取颜色令牌（避免 hex 传入 hsl(var(--h))），类型/目录按名称哈希走色相
const MATURITY_COLORS: Record<string, string> = {
  SEEDLING: 'var(--seedling)',
  GROWING: 'var(--growing)',
  EVERGREEN: 'var(--evergreen)'
}
const dotColor = computed(() =>
  kind.value === 'maturity' ? (MATURITY_COLORS[value.value.toUpperCase()] || 'var(--accent)') : null
)
const hue = computed(() => typeHueOf(value.value))

const heading = computed(() => {
  if (!kind.value || !value.value) {
    // 无轴但有叠加条件：这时是一份「条件结果」，不该继续显示索引
    if (q.value) return `「${q.value}」的搜索结果`
    if (tagOverlay.value) return `#${tagOverlay.value}`
    return '分类'
  }
  if (kind.value === 'maturity') return MATURITY_LABEL[value.value.toUpperCase()] || value.value
  // 目录轴：标题只留叶子目录名（`ltl/01-编程语言` → `01-编程语言`），完整路径放在副标题
  if (kind.value === 'dir') return value.value.slice(value.value.lastIndexOf('/') + 1) || value.value
  return value.value
})

/** 面包屑逐级：目录轴按 `/` 拆开，每一层都能点回上一级（`ltl/03-数据库/MongoDB` 三层就是三个链接） */
const crumbs = computed<{ label: string; to: string }[]>(() => {
  if (!kind.value || !value.value) return []
  if (kind.value !== 'dir') return [{ label: KIND_LABEL[kind.value], to: `/browse?kind=${kind.value}&value=${encodeURIComponent(value.value)}` }]
  const segs = value.value.split('/').filter(Boolean)
  return segs.map((seg, i) => ({
    label: seg,
    to: `/browse?kind=dir&value=${encodeURIComponent(segs.slice(0, i + 1).join('/'))}`
  }))
})

/** 标题下的说明行：目录轴显示完整路径，其余轴显示轴名 */
const subline = computed(() => {
  if (!kind.value || !value.value) return q.value ? '在全部笔记中搜索' : '全部笔记'
  return kind.value === 'dir' ? value.value : `按${KIND_LABEL[kind.value]}`
})

const list = ref<any>(null)
const loading = ref(false)
// 取数失败要能和「这一类本来就没有笔记」区分开：前者给重试，后者给返回总览
const loadError = ref<unknown>(null)

const loadNotes = async () => {
  // 索引形态只在「没有任何条件」时成立；带 tag 或 q 都算一份结果
  if (isIndex.value && !tagOverlay.value && !q.value) {
    list.value = null
    return
  }
  loading.value = true
  loadError.value = null
  try {
    list.value = await requestFetch('/api/notes', {
      query: { page: page.value, pageSize: 20, sort: sort.value, ...filterQuery.value }
    })
  } catch (e) {
    loadError.value = e
    list.value = null
  } finally {
    loading.value = false
  }
}

// SSR 首屏与客户端 query 变化共用同一条路径（与 /notes 一致：手动取数，不依赖 useAsyncData 缓存）
await loadNotes()
watch(() => [route.query.kind, route.query.value, route.query.tag, route.query.q, route.query.page, route.query.sort], () => loadNotes())

// 密度：与其余三套骨架共用同一键同一词表（see useNoteDensity）
const { density, setDensity } = useNoteDensity()

const updateQuery = (patch: Record<string, string | undefined>) => {
  const next: Record<string, any> = { ...route.query, ...patch }
  for (const k of Object.keys(next)) {
    if (next[k] === undefined || next[k] === '') delete next[k]
  }
  router.push({ query: next })
}

// 页内搜索：在分类结果里最常做的下一步是「再缩小一点」，而此前只能退回总览再用 ⌘K 全局搜，
// 等于每筛一次就丢掉已经选好的分类。这里把 q 作为正交条件叠加在同一份结果上。
const searchInput = ref(q.value)
watch(q, (v) => { searchInput.value = v })
const submitSearch = () => updateQuery({ q: searchInput.value.trim() || undefined, page: undefined })
const clearSearch = () => { searchInput.value = ''; updateQuery({ q: undefined, page: undefined }) }

const sortOptions = [  { key: 'updated', label: '最近更新' },
  { key: 'title', label: '标题' },
  { key: 'reading', label: '阅读时长' }
]

const emptyReason = computed(() => {
  if (kind.value === 'type' && value.value === UNTYPED) return '所有笔记都至少带一个 type/* 标签了。'
  if (kind.value === 'maturity') return `没有成熟度为「${heading.value}」的已发布笔记。`
  if (q.value) return `这一类下没有同时匹配「${q.value}」的笔记。`
  if (tagOverlay.value) return `这一类下没有同时带「${tagOverlay.value}」标签的笔记。`
  return '这一类下暂时还没有已发布的笔记。'
})

useHead({ title: () => (heading.value && !isIndex.value ? `${heading.value} · 拾光` : '分类 · 拾光') })
</script>

<template>
  <div class="max-w-[880px] mx-auto px-4 sm:px-6 py-8">
    <!-- 索引形态：无轴、无搜索词、且无叠加标签时才显示分类索引 -->
    <div v-if="isIndex && !q && !tagOverlay" class="browse-index">
      <NuxtLink
        to="/"
        class="inline-flex items-center gap-1.5 text-ds-xs text-ink-3 hover:text-ink transition-colors duration-micro mb-5"
      >
        <ArrowLeft class="w-3.5 h-3.5" />返回总览
      </NuxtLink>
      <FacetIndex />
    </div>

    <template v-else>
      <!-- 面包屑：分类 → 轴 → 目录逐级。目录轴按 `/` 拆开，每一层都能点回上一级，
           这样 `ltl/03-数据库/MongoDB` 不再只是一个不可拆的字符串（此前只能整层退回索引） -->
      <nav class="flex flex-wrap items-center gap-1.5 text-ds-xs text-ink-3 mb-4" aria-label="面包屑">
        <NuxtLink to="/browse" class="hover:text-ink transition-colors duration-micro inline-flex items-center gap-1">
          <ArrowLeft class="w-3.5 h-3.5" />分类
        </NuxtLink>
        <template v-for="(c, i) in crumbs" :key="c.to">
          <span aria-hidden="true">/</span>
          <NuxtLink
            v-if="i < crumbs.length - 1"
            :to="c.to"
            class="hover:text-ink transition-colors duration-micro truncate max-w-[14rem]"
          >{{ c.label }}</NuxtLink>
          <span v-else class="text-ink-2 truncate max-w-[18rem]" aria-current="page">{{ c.label }}</span>
        </template>
        <template v-if="!crumbs.length">
          <span aria-hidden="true">/</span>
          <span class="text-ink-2" aria-current="page">全部笔记</span>
        </template>
      </nav>

      <header class="mb-6">
        <div class="flex items-baseline justify-between gap-3 mb-3">
          <div class="min-w-0">
            <p class="text-ds-xs text-ink-3 mb-1 truncate">{{ subline }}</p>
            <h1 class="text-ds-2xl font-bold tracking-tight text-ink flex items-center gap-2 min-w-0">
              <i
                class="w-2 h-2 rounded-full shrink-0"
                :class="dotColor ? '' : 'hue-chip'"
                :style="dotColor ? { backgroundColor: dotColor } : { '--h': `var(${hue})` }"
                aria-hidden="true"
              ></i>
              <span class="truncate">{{ heading || '未知分类' }}</span>
            </h1>
          </div>
          <span v-if="list" class="text-ds-xs text-ink-3 font-mono shrink-0">{{ list.total }} 篇</span>
        </div>

        <form class="mb-3" role="search" @submit.prevent="submitSearch">
          <div class="flex items-center gap-2 h-9 px-2.5 rounded-ctl border border-line bg-surface-2 focus-within:border-[color:var(--accent-40)] transition-colors duration-micro">
            <Search class="w-3.5 h-3.5 text-ink-3 shrink-0" aria-hidden="true" />
            <input
              v-model="searchInput"
              type="text"
              enterkeyhint="search"
              class="flex-1 min-w-0 bg-transparent text-ds-sm text-ink outline-none placeholder:text-ink-3"
              :placeholder="`在「${heading || '全部笔记'}」里搜索…`"
              aria-label="在当前位置搜索笔记"
            />
            <button
              v-if="searchInput"
              type="button"
              class="text-ink-3 hover:text-ink transition-colors duration-micro"
              aria-label="清空搜索"
              @click="clearSearch"
            ><X class="w-3.5 h-3.5" /></button>
          </div>
        </form>

        <div class="flex flex-wrap items-center gap-2.5">
          <div class="inline-flex items-center rounded-ctl border border-line bg-surface-2 p-0.5" role="group" aria-label="排序方式">
            <button
              v-for="o in sortOptions"
              :key="o.key"
              class="px-2.5 h-7 rounded-xs text-ds-xs transition-colors duration-micro"
              :class="sort === o.key ? 'bg-accent text-[var(--accent-ink)] font-semibold' : 'text-ink-2 hover:bg-surface-3'"
              :aria-pressed="sort === o.key"
              @click="updateQuery({ sort: o.key === 'updated' ? undefined : o.key, page: undefined })"
            >{{ o.label }}</button>
          </div>

          <div class="inline-flex items-center rounded-ctl border border-line bg-surface-2 p-0.5" role="group" aria-label="列表密度">
            <button
              class="w-7 h-7 rounded-xs flex items-center justify-center transition-colors duration-micro"
              :class="density === 'standard' ? 'bg-accent text-[var(--accent-ink)]' : 'text-ink-2 hover:bg-surface-3'"
              title="标准密度"
              aria-label="标准密度"
              :aria-pressed="density === 'standard'"
              @click="setDensity('standard')"
            ><LayoutList class="w-4 h-4" /></button>
            <button
              class="w-7 h-7 rounded-xs flex items-center justify-center transition-colors duration-micro"
              :class="density === 'compact' ? 'bg-accent text-[var(--accent-ink)]' : 'text-ink-2 hover:bg-surface-3'"
              title="紧凑密度"
              aria-label="紧凑密度"
              :aria-pressed="density === 'compact'"
              @click="setDensity('compact')"
            ><Rows3 class="w-4 h-4" /></button>
          </div>

          <NuxtLink to="/notes" class="text-ds-sm text-accent-text hover:underline inline-flex items-center gap-1 ml-auto">
            全部笔记<ArrowRight class="w-3.5 h-3.5" />
          </NuxtLink>
        </div>

        <!-- 叠加条件：标签与搜索词都是正交的，各给一个可清除的 chip，别让人猜现在筛了几层 -->
        <div v-if="tagOverlay || q" class="flex flex-wrap items-center gap-2 mt-3">
          <span class="text-ds-xs text-ink-3">叠加条件</span>
          <button
            v-if="tagOverlay"
            type="button"
            class="chip-clear"
            :aria-label="`清除标签筛选 ${tagOverlay}`"
            @click="updateQuery({ tag: undefined, page: undefined })"
          >
            #{{ tagOverlay }}<span aria-hidden="true">×</span>
          </button>
          <button
            v-if="q"
            type="button"
            class="chip-clear"
            :aria-label="`清除搜索词 ${q}`"
            @click="clearSearch"
          >
            “{{ q }}”<span aria-hidden="true">×</span>
          </button>
          <button
            v-if="tagOverlay && q"
            type="button"
            class="text-ds-xs text-ink-3 hover:text-ink transition-colors duration-micro underline underline-offset-2"
            @click="updateQuery({ tag: undefined, q: undefined, page: undefined })"
          >全部清除</button>
        </div>
      </header>

      <NoteListSkeleton v-if="loading" :rows="6" />

      <EmptyState
        v-else-if="loadError"
        variant="error"
        title="没能加载这一类的笔记"
        reason="请求没有返回结果，可能是网络中断或服务正在重启。笔记本身没有受影响。"
        @retry="loadNotes"
      />

      <ul v-else-if="list?.notes?.length" class="space-y-1 mb-8" :class="density === 'compact' ? 'space-y-0.5' : ''">
        <li v-for="note in list.notes" :key="note.slug">
          <NoteRow :note="note" :compact="density === 'compact'" />
        </li>
      </ul>

      <EmptyState v-else :reason="emptyReason" action-text="回到分类索引" action-to="/browse" />

      <Pagination
        v-if="list && list.totalPages > 1"
        :page="page"
        :total-pages="list.totalPages"
        @change="(p: number) => updateQuery({ page: String(p) })"
      />
    </template>
  </div>
</template>

<style scoped>
.chip-clear{display:inline-flex;align-items:center;gap:6px;min-height:26px;padding:2px 9px;border-radius:999px;border:1px solid var(--line);font-size:12px;color:var(--ink-2);transition:background 160ms,border-color 160ms}
.chip-clear:hover{border-color:var(--line-strong);background:var(--surface-2)}
.chip-clear:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
</style>
