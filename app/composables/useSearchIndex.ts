/**
 * 客户端检索索引 —— 让"输入即过滤"成立，且不发任何请求。
 *
 * 为什么可以在客户端做：全库 2107 篇的 slug + 标题合计约 90KB，
 * 而这份数据本来就随布局的 /api/vault/tree 进了首屏 payload。复用它，
 * 拿到的就是"零额外请求 + 命中 < 1ms"的即时搜索，替掉原来"按回车才搜"。
 *
 * 加载时机：首个用到它的组件挂载后 requestIdleCallback 触发，不在首屏抢主线程。
 */
import { scoreSearchEntry, type SearchIndexEntry } from '~/utils/searchScore'

export type SearchHit = {
  slug: string
  title: string
  dir: string
  /** 标题里第一个命中的下标，-1 表示只在路径里命中 */
  titleMatch: number
  score: number
}

type RawNode = {
  slug?: string
  path?: string
  title?: string
  name?: string
  children?: RawNode[]
}

type Entry = SearchIndexEntry

export const useSearchIndex = () => {
  const entries = useState<Entry[]>('search-index-entries', () => [])
  const loading = useState<boolean>('search-index-loading', () => false)
  const ready = computed(() => entries.value.length > 0)
  const { data: cachedTree } = useNuxtData<any>('vault-tree')

  const invalidate = () => {
    entries.value = []
  }

  /** 复用已拉取的 vault-tree 缓存（零重复网络请求），仅缓存为空时兜底请求一次 */
  const build = async () => {
    if (loading.value || ready.value) return
    loading.value = true
    let roots: RawNode[] = []
    const existing = cachedTree.value
    if (existing) {
      roots = (Array.isArray(existing) ? existing : (existing.tree || existing.notes || [])) as RawNode[]
    } else {
      try {
        const res = await $fetch<{ tree?: RawNode[]; notes?: RawNode[] } | RawNode[]>('/api/vault/tree')
        roots = (Array.isArray(res) ? res : (res.tree || res.notes || [])) as RawNode[]
      } catch {
        loading.value = false
        return
      }
    }
    // 逐片推进：用显式栈遍历（不递归），每片最多处理 240 个节点。
    // 递归版 flatten 会把一个 3000 叶的大目录一口气跑完，那正是 90ms 长任务的来源。
    const out: Entry[] = []
    const stack: RawNode[] = [...roots].reverse()
    const slice = () => {
      let budget = 240
      while (budget-- > 0 && stack.length) {
        const n = stack.pop()
        if (!n) continue
        const slug = (n.slug || '').replace(/^\/+/, '')
        const title = (n.title || n.name || '').trim()
        if (slug && title && !n.children) {
          const cut = slug.lastIndexOf('/')
          const dir = cut > 0 ? slug.slice(0, cut) : ''
          out.push({
            slug,
            title,
            dir,
            lowTitle: title.toLowerCase(),
            lowSlug: slug.toLowerCase(),
            depth: dir ? dir.split('/').length : 0
          })
        }
        if (n.children?.length) for (let i = n.children.length - 1; i >= 0; i--) { const child = n.children[i]; if (child) stack.push(child) }
      }
      if (stack.length) return false
      entries.value = out
      loading.value = false
      return true
    }
    runIdle(slice)
  }

  type IdleWindow = Window & {
    requestIdleCallback?: (cb: (d: { timeRemaining: () => number }) => void, o?: { timeout: number }) => number
  }
  const runIdle = (task: () => boolean) => {
    if (!import.meta.client) return
    const w = window as IdleWindow
    const step = () => {
      if (task()) return
      if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(step, { timeout: 400 })
      else setTimeout(step, 60)
    }
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(step, { timeout: 400 })
    else setTimeout(step, 60)
  }

  /** 按需构建：仅在用户打开检索入口时触发，不在挂载首屏跑空闲长任务 */
  const ensure = () => {
    if (!import.meta.client || ready.value || loading.value) return
    void build()
  }

  // 目录树刷新后自动失效旧索引，确保新增/删除/重命名笔记立即可搜
  watch(cachedTree, () => {
    if (entries.value.length) invalidate()
  })

  // 热路径（每次按键）：只做 indexOf + 数组 push，2107 条在 4× 节流下也只要几毫秒。
  // 之前的写法每条都要 toLowerCase / split，单次命中 87ms —— 那是"输入卡"的根。
  const query = (raw: string, limit = 8): SearchHit[] => {
    const q = raw.trim().toLowerCase()
    if (!q) return []
    const hits: SearchHit[] = []
    // 曾经这里还有一层「字符散落命中」（"rusown" → Rust 所有权模型）：
    // 它要为每条记录逐字符扫一遍标题+slug，2107 条在 4× CPU 下每次按键多花 40ms+，
    // 收益却是少数缩略输入。撤掉，只保留子串匹配（标题 / 路径），按键成本回落到 2~4ms。
    for (const e of entries.value) {
      const scored = scoreSearchEntry(e, q)
      if (!scored) continue
      hits.push({ slug: e.slug, title: e.title, dir: e.dir, titleMatch: scored.titleMatch, score: scored.score })
    }
    hits.sort((a, b) => b.score - a.score || a.title.length - b.title.length)
    return hits.slice(0, limit)
  }

  return { entries, ready, loading, ensure, build, invalidate, query }
}
