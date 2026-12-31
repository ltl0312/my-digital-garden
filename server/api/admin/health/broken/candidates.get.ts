import { createError, defineEventHandler, getQuery } from 'h3'
import { requireAdmin } from '../../../../utils/auth'
import { prisma } from '../../../../utils/db'
import { normalizeLinkTarget, resolveLinkTargets } from '../../../../utils/broken-links'

/**
 * 断链修复候选：`GET /api/admin/health/broken/candidates?target=xxx&limit=8`
 *
 * 巡检只知道「这个目标不存在」，但作者通常只是**写错了名字**（少了后缀、用了
 * 旧标题、大小写/空格不一致）。这个接口把「最可能想指向哪篇」猜出来，
 * 前端据此一键改写，而不是让人自己去结构树里翻 2000 篇。
 *
 * 打分口径（纯字符串相似，不查向量库，全库 2000+ 篇一次算出 <100ms）：
 *   - dice 二元组相似 0.45（对中文标题最有效）
 *   - 包含关系      0.25（`Redis持久化` ⊂ `Redis持久化与AOF重写`）
 *   - 词集合 Jaccard 0.15（按 / _ - 空格 切词，抓「同主题不同命名」）
 *   - 路径前缀重合  0.15（同目录的笔记更可能是作者想指向的那篇）
 * 每个候选取 slug / title / aliases 三者的最高分。
 *
 * 只读：不写盘、不改库。
 */

const DEFAULT_LIMIT = 8
const MAX_LIMIT = 20
/** 低于这个分数基本是噪声（0.28 ≈ 「只有一两个二元组重合」） */
const MIN_SCORE = 0.28

function squash(s: string): string {
  return s
    .toLowerCase()
    .replace(/\.md$/i, '')
    .replace(/[\s_\-·・。，,、;；:：!！?？'"“”‘’()（）[\]{}【】《》<>/\\|+*#@~^]/g, '')
}

function bigrams(s: string): Set<string> {
  const set = new Set<string>()
  if (s.length < 2) {
    if (s) set.add(s)
    return set
  }
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
  return set
}

function dice(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const A = bigrams(a)
  const B = bigrams(b)
  let inter = 0
  for (const g of A) if (B.has(g)) inter += 1
  return (2 * inter) / (A.size + B.size)
}

function tokensOf(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[/\\\s_\-·.,:;、，。（）()[\]【】|]+/)
    .map(t => t.trim())
    .filter(Boolean)
}

function jaccard(a: string[], b: string[]): number {
  const A = new Set(a)
  const B = new Set(b)
  if (!A.size || !B.size) return 0
  let inter = 0
  for (const t of A) if (B.has(t)) inter += 1
  return inter / (A.size + B.size - inter)
}

/** 共享的路径前缀段数 / 较长者段数（同目录优先） */
function pathShare(a: string, b: string): number {
  const A = a.split('/').slice(0, -1)
  const B = b.split('/').slice(0, -1)
  if (!A.length || !B.length) return 0
  let same = 0
  for (let i = 0; i < Math.min(A.length, B.length); i++) {
    if (A[i] !== B[i]) break
    same += 1
  }
  return same / Math.max(A.length, B.length)
}

/** 单个候选（可能来自 slug / title / alias 三种写法）的综合分 */
function scoreOne(
  targetSquashed: string,
  targetTokens: string[],
  targetSlug: string,
  variant: string,
  candidateSlug: string
): number {
  const candSquashed = squash(variant)
  if (!candSquashed) return 0
  const d = dice(targetSquashed, candSquashed)
  const shortSide = Math.min(targetSquashed.length, candSquashed.length)
  const ratio = shortSide / Math.max(targetSquashed.length, candSquashed.length)
  // 「包含」只在两个名字长度接近时才算证据：`docker基础概念` 里恰好有 `ck`，
  // 若照旧认作包含，ClickHouse 就会挤进 Docker 断链的候选里（真机验证时踩到）。
  const contained =
    shortSide >= 3 && ratio >= 0.4 &&
    (targetSquashed.includes(candSquashed) || candSquashed.includes(targetSquashed))
      ? 1
      : 0
  const j = jaccard(targetTokens, tokensOf(variant))
  const p = pathShare(targetSlug, candidateSlug)
  // 覆盖率折价：`Docker` 只是 `Docker基础概念` 的一部分，给出它的同时要让分数低下来，
  // 免得「父级同名笔记」把更贴切的候选压在下面。
  const coverageFactor = 0.35 + 0.65 * ratio
  return (0.45 * d + 0.25 * contained + 0.15 * j + 0.15 * p) * coverageFactor
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const q = getQuery(event)
  const target = normalizeLinkTarget(q.target)
  if (!target) {
    throw createError({
      statusCode: 400,
      message: '缺少 target 参数',
      data: { code: 'TARGET_REQUIRED' }
    })
  }

  const rawLimit = Number(q.limit)
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(1, Math.trunc(rawLimit)), MAX_LIMIT)
    : DEFAULT_LIMIT

  // 全库一次取出（slug 是唯一稳定标识，title/aliases 用来扩大命中面）
  const rows = await prisma.note.findMany({
    select: { slug: true, title: true, metadata: true }
  })

  const targetSquashed = squash(target)
  const targetTokens = tokensOf(target)

  const scored: { slug: string; title: string; score: number; matched: string; path: string }[] = []
  for (const row of rows) {
    const meta = row.metadata as { aliases?: unknown } | null
    const aliases = Array.isArray(meta?.aliases)
      ? (meta.aliases as unknown[]).filter((a): a is string => typeof a === 'string')
      : []
    const base = row.slug.split('/').pop() ?? row.slug
    const variants = [base, row.title, ...aliases]
    let best = 0
    let matched = ''
    for (const v of variants) {
      const s = scoreOne(targetSquashed, targetTokens, target, v, row.slug)
      if (s > best) {
        best = s
        matched = v
      }
    }
    if (best < MIN_SCORE) continue
    scored.push({
      slug: row.slug,
      title: row.title,
      score: Math.round(best * 1000) / 1000,
      matched,
      path: row.slug
    })
  }

  scored.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug))

  // target 现在是否已经能解析（可能作者刚补了笔记，或另一个窗口刚修过）。
  // 返回布尔 + 命中 slug：调用方（useLinkCheck）判的是 `alreadyResolves === false`，
  // 早期直接回 slug|null 会让这条判定永远不成立 —— 真机验证时发现，契约必须是布尔。
  const resolved = await resolveLinkTargets([target])
  const resolvedSlug = resolved.get(target) ?? null

  return {
    target,
    alreadyResolves: resolvedSlug !== null,
    resolvedSlug,
    candidates: scored.slice(0, limit)
  }
})
