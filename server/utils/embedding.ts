import { prisma } from './db'

/**
 * 笔记向量（语义检索 / 相关笔记）。
 *
 * 为什么先用「本地哈希向量」而不是调用 embedding API：
 *   · 库里 2378 篇、全站检索是高频动作，外网 embedding 调用会让搜索延迟从毫秒级
 *     跳到数百毫秒，还要处理限流与密钥轮换；
 *   · 站点已有 FTS（trigram）索引，语义层要补的是「换词也能搜到」，
 *     词袋哈希在中文技术笔记上的召回够用，且**零依赖、可离线、可复现**；
 *   · 真需要更强语义时，只要替换 `embedText`（例如接 bge-m3），
 *     写入与检索两侧都按 `model` 字段隔离，回填任务会按 model 全量重算。
 *
 * 向量一律**预先归一化**：余弦相似度退化成点积，一次遍历就能排序。
 * 存储用 jsonb（不是 pgvector）：见 prisma/schema.prisma 里 NoteEmbedding 的注释。
 */

export const EMBED_MODEL = 'local-hash-512'
export const EMBED_DIM = 512

/** 词元切分：ASCII 词 + CJK 单字与二元组（中文技术笔记里二元组的信息量最大） */
function tokens(text: string): string[] {
  const out: string[] = []
  const lower = text.toLowerCase()
  const ascii = lower.match(/[a-z0-9][a-z0-9+#._-]*/g) ?? []
  for (const w of ascii) {
    if (w.length >= 2 && !/^\d+$/.test(w)) out.push(w)
  }
  const cjkRuns = lower.match(/[\u4e00-\u9fff\u3400-\u4dbf]+/g) ?? []
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length; i++) {
      out.push(run[i]!)
      if (i + 1 < run.length) out.push(run.slice(i, i + 2))
    }
  }
  return out
}

/** FNV-1a 32 位：把词元映射到维度下标（稳定、跨进程一致，不需要种子） */
function hashToken(token: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 文本 → 归一化向量（长度固定 EMBED_DIM） */
export function embedText(text: string): number[] {
  const vec = new Array<number>(EMBED_DIM).fill(0)
  const counts = new Map<string, number>()
  for (const t of tokens(text)) counts.set(t, (counts.get(t) ?? 0) + 1)
  for (const [token, tf] of counts) {
    const idx = hashToken(token) % EMBED_DIM
    // 次线性词频：长文里高频词不该压倒主题词
    vec[idx]! += 1 + Math.log(tf)
  }
  let norm = 0
  for (const v of vec) norm += v * v
  norm = Math.sqrt(norm)
  if (norm > 0) for (let i = 0; i < vec.length; i++) vec[i] = vec[i]! / norm
  return vec
}

/** 点积 = 余弦（两侧都已归一化） */
export function dot(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  let s = 0
  for (let i = 0; i < n; i++) s += a[i]! * b[i]!
  return s
}

/** 单篇入库（markdown.ts 入库后调用；失败只打日志，不影响主流程） */
export async function indexNoteEmbedding(note: {
  id: string
  slug: string
  title: string
  content: string
}): Promise<void> {
  try {
    const vec = embedText(`${note.title}\n${note.content.slice(0, 8000)}`)
    await prisma.noteEmbedding.upsert({
      where: { noteId: note.id },
      update: { slug: note.slug, model: EMBED_MODEL, dim: EMBED_DIM, vec: vec as never },
      create: { noteId: note.id, slug: note.slug, model: EMBED_MODEL, dim: EMBED_DIM, vec: vec as never }
    })
  } catch (e) {
    console.warn('[garden] 向量写入失败：', (e as Error)?.message || e)
  }
}

// ---------- 内存索引（检索侧） ----------

interface MemIndex {
  loadedAt: number
  rows: Array<{ slug: string; title: string; vec: number[] }>
}

let memIndex: MemIndex | null = null
const MEM_TTL_MS = 5 * 60_000

async function loadIndex(): Promise<MemIndex> {
  const now = Date.now()
  if (memIndex && now - memIndex.loadedAt < MEM_TTL_MS) return memIndex
  const rows = await prisma.noteEmbedding.findMany({
    where: { model: EMBED_MODEL },
    select: { slug: true, vec: true }
  })
  const titles = new Map(
    (
      await prisma.note.findMany({
        where: { slug: { in: rows.map(r => r.slug) } },
        select: { slug: true, title: true }
      })
    ).map(r => [r.slug, r.title])
  )
  memIndex = {
    loadedAt: now,
    rows: rows.map(r => ({
      slug: r.slug,
      title: titles.get(r.slug) ?? r.slug,
      vec: Array.isArray(r.vec) ? (r.vec as number[]) : []
    }))
  }
  return memIndex
}

export function invalidateEmbeddingIndex(): void {
  memIndex = null
}

export interface SemanticHit {
  slug: string
  title: string
  score: number
}

/** 纯向量检索 */
export async function semanticSearch(query: string, limit = 10): Promise<SemanticHit[]> {
  const q = embedText(query)
  const { rows } = await loadIndex()
  const hits: SemanticHit[] = []
  for (const r of rows) {
    if (!r.vec.length) continue
    const s = dot(q, r.vec)
    if (s > 0) hits.push({ slug: r.slug, title: r.title, score: Math.round(s * 1000) / 1000 })
  }
  hits.sort((a, b) => b.score - a.score)
  return hits.slice(0, Math.min(Math.max(1, limit), 100))
}

/** 相关笔记（用目标笔记自己的向量，排除自身与同目录近重复） */
export async function relatedNotes(slug: string, limit = 5): Promise<SemanticHit[]> {
  const { rows } = await loadIndex()
  const self = rows.find(r => r.slug === slug)
  if (!self) return []
  const dirPrefix = slug.includes('/') ? slug.slice(0, slug.lastIndexOf('/') + 1) : ''
  const hits: SemanticHit[] = []
  for (const r of rows) {
    if (r.slug === slug) continue
    const s = dot(self.vec, r.vec)
    if (s <= 0.05) continue
    hits.push({ slug: r.slug, title: r.title, score: Math.round(s * 1000) / 1000 })
  }
  hits.sort((a, b) => b.score - a.score)
  // 同目录的兄弟笔记通常已被正文双链覆盖，这里优先给跨目录的语义邻居
  const cross = hits.filter(h => !dirPrefix || !h.slug.startsWith(dirPrefix))
  const pool = cross.length >= limit ? cross : [...cross, ...hits.filter(h => dirPrefix && h.slug.startsWith(dirPrefix))]
  return pool.slice(0, Math.min(Math.max(1, limit), 50))
}

export interface BackfillResult {
  scanned: number
  written: number
  skipped: number
  failed: number
  remaining: number
}

/**
 * 回填：把已入库但没有向量（或 model 过期）的笔记补上向量。
 * @param opts.limit 本次最多处理多少篇（分批跑，避免一次请求跑几分钟）
 */
export async function backfillEmbeddings(opts: { limit?: number; force?: boolean } = {}): Promise<BackfillResult> {
  const limit = Math.min(Math.max(1, opts.limit ?? 200), 5000)
  const have = await prisma.noteEmbedding.findMany({
    where: { model: EMBED_MODEL },
    select: { noteId: true }
  })
  const haveSet = new Set(have.map(r => r.noteId))

  const notes = await prisma.note.findMany({
    where: opts.force ? {} : haveSet.size ? { id: { notIn: [...haveSet] } } : {},
    select: { id: true, slug: true, title: true, content: true },
    orderBy: { updatedAt: 'desc' },
    take: limit
  })

  let written = 0
  let failed = 0
  for (const n of notes) {
    try {
      await indexNoteEmbedding(n)
      written++
    } catch {
      failed++
    }
  }
  invalidateEmbeddingIndex()

  const [totalNotes, totalEmbeds] = await Promise.all([
    prisma.note.count(),
    prisma.noteEmbedding.count({ where: { model: EMBED_MODEL } })
  ])
  return {
    scanned: notes.length,
    written,
    skipped: notes.length - written - failed,
    failed,
    remaining: Math.max(0, totalNotes - totalEmbeds)
  }
}
