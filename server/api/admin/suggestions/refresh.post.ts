import { createError, defineEventHandler, readBody } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/db'
import { generateSuggestions } from '../../../utils/suggest'

/**
 * 增量重算：`POST /api/admin/suggestions/refresh`
 *
 * body: `{ limit?: number, useLlm?: boolean, dryRun?: boolean }`
 *
 * 为什么需要它：全量重算 2378 篇既慢又烧 token，而真实世界里「变脏」的只有一小撮 ——
 *   · 笔记改过了，但挂着的建议还是旧内容算出来的（note.updatedAt > suggestion.updatedAt）
 *   · 根本没建议（新导入、上次失败）
 *   · 标签为空或领域为空（这类笔记永远值得重算一次）
 * 这里只把这些「确定过时」的挑出来，其余原样不动。
 *
 * dryRun 只报数量，方便先看看这次会动多少篇。
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const body = (await readBody(event).catch(() => null)) as
    | { limit?: unknown; useLlm?: unknown; dryRun?: unknown }
    | null
  const limit = Math.min(Math.max(1, Number(body?.limit) || 200), 2000)
  const useLlm = body?.useLlm === true
  const dryRun = body?.dryRun === true

  const [notes, pending] = await Promise.all([
    prisma.note.findMany({
      where: { isPublished: true },
      select: {
        id: true,
        slug: true,
        updatedAt: true,
        domainLevel1: true,
        _count: { select: { tags: true } }
      }
    }),
    prisma.suggestion.findMany({
      where: { status: 'pending' },
      select: { noteId: true, updatedAt: true }
    })
  ])

  const pendingAt = new Map<string, Date>()
  for (const s of pending) {
    const cur = pendingAt.get(s.noteId)
    if (!cur || s.updatedAt > cur) pendingAt.set(s.noteId, s.updatedAt)
  }

  const reasons: Record<string, number> = { stale: 0, missing: 0, bare: 0 }
  const stale: string[] = []
  for (const n of notes) {
    const at = pendingAt.get(n.id)
    let why: keyof typeof reasons | null = null
    if (!at) why = 'missing'
    else if (n.updatedAt > at) why = 'stale'
    else if (!n.domainLevel1 || n._count.tags === 0) why = 'bare'
    if (!why) continue
    reasons[why] = (reasons[why] ?? 0) + 1
    stale.push(n.slug)
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      published: notes.length,
      stale: stale.length,
      reasons,
      sample: stale.slice(0, 20),
      wouldProcess: Math.min(stale.length, limit)
    }
  }

  const batch = stale.slice(0, limit)
  const out = batch.length ? await generateSuggestions(batch, { useLlm, force: true }) : null

  return {
    ok: true,
    dryRun: false,
    published: notes.length,
    stale: stale.length,
    reasons,
    considered: batch.length,
    remaining: Math.max(0, stale.length - batch.length),
    stats: out?.stats ?? null,
    sample: out?.results.slice(0, 20) ?? []
  }
})
