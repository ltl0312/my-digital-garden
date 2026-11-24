// 笔记列表取数的单源实现（「全部笔记」与任何按 query 取列表的页面共用）
//
// 为什么要把取数从页面里搬出来：参数拼装、loading/error/data、route.query 监听
// 原先散在 notes/index.vue 里，每多一个入口（health 筛选、搜索命中片段）就要再抄一遍，
// 三份拷贝漂移的结果是「A 页面记得传 dir、B 页面忘了」。这里只留一份。
//
// **keepPreviousData 是这套取数的核心语义**：切分页 / 换标签 / 改排序时，新数据回来之前
// 旧 list 一直留着（页面只在顶部显示 2px 进度条），而不是把 list 置 null 让整屏退回骨架。
// 整屏骨架只在「首次加载」（list 仍为 null）时出现 —— 那才是真的没有内容可显示。
// 骨架闪烁不只是难看：列表高度从 8 行骨架塌回 0 再撑开，滚动位置会丢，用户刚点的标签
// 也跟着跑走。
export type NoteHealthFilter = 'isolated' | 'linked'

/** 列表单行（与 /api/notes 出参、NoteRow 的 props 对齐；snippet/matchField 为搜索态新增） */
export interface NoteListItem {
  slug: string
  title: string
  summary?: string | null
  /** 搜索命中片段：纯文本 ≤120 字，命中词左右各 60 字。无命中时后端不返回 */
  snippet?: string | null
  /** 命中位置：只在有 snippet 时出现，用来判断该高亮标题还是正文片段 */
  matchField?: 'title' | 'content'
  maturity: string
  readingTime?: number | null
  updatedAt: string
  tags?: { tag: { name: string; count?: number } }[]
  [key: string]: unknown
}

export interface NoteListResult {
  notes: NoteListItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface NoteListFilters {
  page: number
  q: string
  tag: string
  dir: string
  sort: string
  /** '' = 不筛；isolated = 零入度且零出度；linked = 至少有一条链接 */
  health: NoteHealthFilter | ''
  /** `type/*` 标签取值（分类页 kind=type）；UNTYPED 表示「一个 type/* 都没有」 */
  type: string
  /** 成熟度枚举，统一大写（SEEDLING / GROWING / EVERGREEN）；'' = 不筛 */
  maturity: string
  /** 生效领域（domainLevel1 或路径派生，服务端 OR 处理） */
  domain: string
}

export interface UseNoteListOptions {
  /** 每页条数，缺省 20（与「全部笔记」列表一致） */
  pageSize?: number
  /**
   * 累积页：loadMore() 把下一页**追加**进 list.notes，而不是替换整个 list。
   * 工作台中栏要的是「边滚边续」的连续阅览，一页 60 条硬顶会让第 61 篇直接不可达。
   */
  accumulate?: boolean
  /**
   * 面板当前是否真的在显示。返回 false 时筛选变化不触发请求 ——
   * 工作台在 `/browse`、`/admin` 上是 `.is-bare`，中栏整列 `display:none`，
   * 若仍跟着 route.query 取数，就会在用户看不见的地方白刷一遍接口。
   */
  enabled?: () => boolean
}

/** 分类页的四个轴（`/browse?kind=&value=`）；tag 不走这里，它是正交叠加条件 */
const FACET_KINDS = ['dir', 'type', 'maturity', 'domain'] as const
export type FacetKind = typeof FACET_KINDS[number]

/** query 里的值可能是 string | string[] | null，统一收敛成单串 */
const one = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? String(v[0] ?? '') : '')

export function useNoteList(options: UseNoteListOptions = {}) {
  const pageSize = options.pageSize ?? 20
  const accumulate = options.accumulate === true
  const route = useRoute()
  // SSR 首屏必须带上当前请求的 cookie/密钥，所以用 useRequestFetch 而不是裸 $fetch
  const requestFetch = useRequestFetch()

  /**
   * 分类页（`/browse?kind=&value=`）与列表页（`/notes?dir=|tag=`）是同一件事的两种 URL。
   * 列表只读 dir|tag 时，右栏按分类筛出了 1970 篇、中栏却还挂着全库 ——「分类」就这么裂成两套。
   * 所以把 kind/value 当等价写法吸收进来：两种 URL 落到同一份 filters 上，只有一个真相。
   */
  const facetKind = computed<FacetKind | ''>(() => {
    const k = one(route.query.kind)
    return (FACET_KINDS as readonly string[]).includes(k) ? (k as FacetKind) : ''
  })
  const facetValue = computed(() => (facetKind.value ? one(route.query.value) : ''))

  const page = computed(() => Math.max(1, Number(one(route.query.page)) || 1))
  const q = computed(() => one(route.query.q))
  const tag = computed(() => one(route.query.tag))
  const dir = computed(() => (facetKind.value === 'dir' ? facetValue.value : one(route.query.dir)))
  const type = computed(() => (facetKind.value === 'type' ? facetValue.value : one(route.query.type)))
  const domain = computed(() => (facetKind.value === 'domain' ? facetValue.value : one(route.query.domain)))
  // 成熟度枚举是大写（SEEDLING/GROWING/EVERGREEN）：分类页传的是小写 seedling，这里统一收敛，
  // 免得同一张分类页在「首页卡」与「手写 URL」两条路上给出不同结果
  const maturity = computed(() => (facetKind.value === 'maturity' ? facetValue.value : one(route.query.maturity)).trim().toUpperCase())
  const sort = computed(() => one(route.query.sort) || 'updated')
  const health = computed<NoteHealthFilter | ''>(() => {
    const h = one(route.query.health)
    // 只认这两个值：手改 URL 传别的值时按「不筛」处理，免得得到一张空列表还以为库空了
    return h === 'isolated' || h === 'linked' ? h : ''
  })

  const filters = computed<NoteListFilters>(() => ({
    page: page.value,
    q: q.value,
    tag: tag.value,
    dir: dir.value,
    sort: sort.value,
    health: health.value,
    type: type.value,
    maturity: maturity.value,
    domain: domain.value
  }))

  const list = ref<NoteListResult | null>(null)
  const loading = ref(false)
  const error = ref<unknown>(null)
  // accumulate 模式下的内部页码：与 URL 上的 page 解耦，续页不改地址栏（否则每续一页都算一次导航）
  const accPage = ref(1)
  const hasMore = ref(false)
  const loadingMore = ref(false)

  // 竞态控制：慢请求后到时会覆盖新结果（快速连点分页时列表会「倒退一页」）。
  // keepPreviousData 下这个错误更显眼 —— 旧数据一直在屏幕上，看不出是谁写回来的。
  let seq = 0

  const buildQuery = (pageNo = accumulate ? accPage.value : page.value) => {
    const query: Record<string, string | number> = { page: pageNo, pageSize, sort: sort.value }
    if (q.value) query.q = q.value
    if (tag.value) query.tag = tag.value
    if (dir.value) query.dir = dir.value
    if (health.value) query.health = health.value
    if (type.value) query.type = type.value
    if (maturity.value) query.maturity = maturity.value
    if (domain.value) query.domain = domain.value
    return query
  }

  const nextHasMore = (res: NoteListResult) => {
    const got = res.notes?.length ?? 0
    const grown = (res.page || 1) * (res.pageSize || pageSize)
    // 两个判据取严：后端 totalPages 与实际拿到的条数都说不该再要了，就停
    return got > 0 && (res.totalPages ? (res.page || 1) < res.totalPages : grown < res.total)
  }

  const reload = async () => {
    const mine = ++seq
    loading.value = true
    error.value = null
    if (accumulate) {
      accPage.value = 1
      loadingMore.value = false
    }
    try {
      const res = await requestFetch<NoteListResult>('/api/notes', { query: buildQuery(accumulate ? 1 : page.value) })
      if (mine !== seq) return
      // 只在拿到新数据这一刻替换 list —— 请求开始时**不动**旧数据
      list.value = res
      hasMore.value = accumulate ? nextHasMore(res) : false
    } catch (e) {
      if (mine !== seq) return
      // 失败不静默：模板里错误态的优先级高于列表，用户看到的是「取数失败 + 重试」，
      // 而不是一张内容照旧、实际已经不再反映当前筛选条件的列表
      error.value = e
      hasMore.value = false
    } finally {
      if (mine === seq) loading.value = false
    }
  }

  /**
   * 续页（仅 accumulate 模式）：把下一页追加进 list.notes，按 slug 去重。
   * 失败时只把 loadingMore 复位并把 error 交给调用方展示 —— 已经拿到的 60 条不能因此消失。
   */
  const loadMore = async () => {
    if (!accumulate || loadingMore.value || loading.value || !hasMore.value || !list.value) return
    const mine = ++seq
    loadingMore.value = true
    const target = accPage.value + 1
    try {
      const res = await requestFetch<NoteListResult>('/api/notes', { query: buildQuery(target) })
      if (mine !== seq) return
      accPage.value = target
      const seen = new Set((list.value.notes ?? []).map(n => n.slug))
      const merged = [...(list.value.notes ?? []), ...(res.notes ?? []).filter(n => !seen.has(n.slug))]
      list.value = { ...res, notes: merged, page: target }
      hasMore.value = nextHasMore(res)
    } catch (e) {
      if (mine !== seq) return
      error.value = e
      hasMore.value = false
    } finally {
      if (mine === seq) loadingMore.value = false
    }
  }

  // 首次加载 = 有请求在飞且本地还没有任何数据 → 页面用整屏骨架
  const firstLoad = computed(() => loading.value && !list.value)
  // 后台换数 = 有请求在飞但旧数据还在 → 页面只在列表顶部显示 2px 进度条
  const refreshing = computed(() => loading.value && !!list.value)
  const isEmpty = computed(() => !!list.value && (list.value.notes?.length ?? 0) === 0)

  /**
   * 触发条件只认「筛选条件的真实变化」，不认 route.query 这个对象本身。
   * route.query 每次导航都会换一个新对象，哪怕内容一模一样；直接 watch 它，
   * 「点开一篇笔记」也会重新取一次第一页 —— 已经续出来的第 61~120 条会凭空消失。
   */
  const filterKey = computed(() => [
    page.value, q.value, tag.value, dir.value, sort.value,
    health.value, type.value, maturity.value, domain.value
  ].join('\u0000'))
  watch(filterKey, () => {
    if (options.enabled && !options.enabled()) return
    void reload()
  })

  return {
    list,
    loading,
    error,
    firstLoad,
    refreshing,
    isEmpty,
    reload,
    filters,
    page,
    q,
    tag,
    dir,
    sort,
    health,
    type,
    maturity,
    domain,
    /** 分类页当前轴（'' = 没走分类页，就是普通列表） */
    facetKind,
    facetValue,
    /** 累积页专用：续下一页 / 还有没有下一页 / 续页进行中 */
    loadMore,
    hasMore,
    loadingMore
  }
}

// ── 命中片段渲染 ────────────────────────────────────────────────────────────
// NoteRow 与 CommandPalette 都要「高亮命中词」，所以放在这里共用一份。
// 安全约定：**先把原始文本切片、逐段转义，再拼 <mark>**。
//   · 不能先转义再查找：snippet 里可能出现 <、&、"，转义后原文变了形，indexOf 会漏命中；
//   · 不能把命中词先包成 <mark> 再整体转义：<mark> 自己也会被转义成 &lt;mark&gt;，
//     页面上就会出现字面标签。
// 结果是：拼进去的 HTML 只由本函数产生，用户/服务端文本永远走转义分支。
const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, c => HTML_ESCAPES[c]!)

export function highlightHtml(text: string, needle: string): string {
  const plain = text || ''
  const n = (needle || '').trim()
  if (!n || !plain) return escapeHtml(plain)
  const lower = plain.toLowerCase()
  const nl = n.toLowerCase()
  let out = ''
  let i = 0
  while (i < plain.length) {
    const at = lower.indexOf(nl, i)
    if (at < 0) {
      out += escapeHtml(plain.slice(i))
      break
    }
    out += escapeHtml(plain.slice(i, at))
    out += `<mark class="bg-[var(--accent-soft)] text-accent rounded-xs px-0.5">${escapeHtml(plain.slice(at, at + n.length))}</mark>`
    i = at + n.length
  }
  return out
}
