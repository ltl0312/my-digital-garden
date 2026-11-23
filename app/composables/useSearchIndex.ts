/**
 * 客户端检索索引 —— 让"输入即过滤"成立，且不发任何请求。
 *
 * 为什么可以在客户端做：全库 2107 篇的 slug + 标题合计约 90KB，
 * 而这份数据本来就随布局的 /api/vault/tree 进了首屏 payload。复用它，
 * 拿到的就是"零额外请求 + 命中 < 1ms"的即时搜索，替掉原来"按回车才搜"。
 *
 * 加载时机：首个用到它的组件挂载后 requestIdleCallback 触发，不在首屏抢主线程。
 */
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

type Entry = {
  slug: string
  title: string
  dir: string
  /** 小写标题+路径，按键时只做一次 indexOf，不再逐条 toLowerCase */
  low: string
  lowSlug: string
  /** 目录深度，打分用；split 一次算好，别在热路径里分配 */
  depth: number
}

export const useSearchIndex = () => {
  const entries = useState<Entry[]>('search-index-entries', () => [])
  const loading = useState<boolean>('search-index-loading', () => false)
  const ready = computed(() => entries.value.length > 0)

  type IdleWindow = Window & {
    requestIdleCallback?: (cb: (d: { timeRemaining: () => number }) => void, o?: { timeout: number }) => number
  }
  /** 把一段工作切成小片丢到空闲帧里，避免一次遍历 2107 条变成 90ms 长任务 */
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

  const build = async () => {
    if (loading.value || ready.value) return
    loading.value = true
    let roots: RawNode[] = []
    try {
      const res = await $fetch<{ tree?: RawNode[]; notes?: RawNode[] } | RawNode[]>('/api/vault/tree')
      roots = (Array.isArray(res) ? res : (res.tree || res.notes || [])) as RawNode[]
    } catch {
      // 索引失败只是没有即时搜索，OmniBar 会退回到回车走接口，不作为错误抛给用户
      loading.value = false
      return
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
            low: (title + ' ' + slug).toLowerCase(),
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

  /** 空闲时建索引：首屏不做这件事 */
  const ensure = () => {
    if (!import.meta.client || ready.value || loading.value) return
    const w = window as IdleWindow
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(() => { void build() }, { timeout: 2500 })
    else setTimeout(() => { void build() }, 900)
  }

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
      let score = 0
      let titleMatch = -1
      const at = e.low.indexOf(q)
      if (at === 0) { score = 100; titleMatch = 0 }
      else if (at > 0) { score = 80 - Math.min(at, 20); titleMatch = at }
      else if (e.lowSlug.includes(q)) score = 40
      if (!score) continue
      score += Math.min(e.depth, 5)
      hits.push({ slug: e.slug, title: e.title, dir: e.dir, titleMatch, score })
    }
    hits.sort((a, b) => b.score - a.score || a.title.length - b.title.length)
    return hits.slice(0, limit)
  }

  return { entries, ready, loading, ensure, build, query }
}
