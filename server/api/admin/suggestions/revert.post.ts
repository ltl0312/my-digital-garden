import { createError, defineEventHandler, readBody } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/db'
import { recentAudits, recordAudit } from '../../../utils/audit-log'
import { restoreNoteTags } from '../../../utils/suggest'

/**
 * 撤销批量审核：`POST /api/admin/suggestions/revert`
 *
 * body: `{ ids: string[] }`（Suggestion id 列表）
 *
 * 为什么能撤销：approveSuggestion 在落库成功后写了一条 `review` 审计，detail 里带
 * `before: { tags, domain }` —— 审核前那篇笔记究竟有哪些标签、领域是什么，是当时记下来的事实，
 * 不是事后猜的。这里按 suggestionId 找回最近的 before 快照，用 restoreNoteTags 原样还原。
 *
 * 边界：
 *   · 只还原标签与领域，不动 Suggestion 状态（这条建议仍算「已审过」，避免它又跳回待审队列
 *     和老内容重复冲突）；
 *   · 找不到审计（例如审核发生在引入审计之前）→ 该条报错跳过，不猜「大概原来是什么」；
 *   · 逐条独立，一条失败不影响其它条。
 */
interface RevertBody {
  ids?: unknown
}

export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event)
  const body = (await readBody(event).catch(() => null)) as RevertBody | null
  const ids = Array.isArray(body?.ids)
    ? (body?.ids as unknown[]).filter((i): i is string => typeof i === 'string' && i.trim().length > 0)
    : []
  if (!ids.length) {
    throw createError({ statusCode: 400, message: '缺少 ids', data: { code: 'IDS_REQUIRED' } })
  }

  const results: Array<{
    id: string
    ok: boolean
    slug?: string
    restoredTags?: string[]
    domainLevel1?: string | null
    error?: string
  }> = []

  for (const id of ids) {
    try {
      const suggestion = await prisma.suggestion.findUnique({
        where: { id },
        select: { id: true, status: true, note: { select: { slug: true } } }
      })
      if (!suggestion) {
        results.push({ id, ok: false, error: '建议不存在' })
        continue
      }
      if (suggestion.status !== 'approved') {
        results.push({ id, ok: false, error: `只有已通过的建议能撤销（当前状态：${suggestion.status}）` })
        continue
      }
      // Suggestion 上没有 slug：它挂的是 noteId，slug 要从笔记上取
      const slug = suggestion.note?.slug || ''
      if (!slug) {
        results.push({ id, ok: false, error: '这条建议关联的笔记已不存在' })
        continue
      }

      // 最新一条带 before 快照的 review 审计（按时间倒序取第一条匹配 suggestionId 的）
      const audits = await recentAudits({ slug, action: 'review', limit: 20 })
      const hit = audits.find((a) => {
        const detail = a.detail as { suggestionId?: string; before?: unknown } | null
        return detail && detail.suggestionId === id && detail.before
      })
      if (!hit) {
        results.push({ id, ok: false, slug, error: '找不到审核前的快照（该次审核可能早于审计功能上线）' })
        continue
      }
      const before = (hit.detail as { before: { tags?: unknown; domain?: unknown } }).before
      const tags = Array.isArray(before.tags)
        ? (before.tags as unknown[]).filter((t): t is string => typeof t === 'string')
        : []
      const domainLevel1 =
        typeof before.domain === 'string' && before.domain.trim() ? before.domain.trim() : null

      const out = await restoreNoteTags({ slug, tags, domainLevel1 })
      results.push({ id, ok: true, slug, restoredTags: out.tags, domainLevel1: out.domainLevel1 })

      await recordAudit({
        slug,
        action: 'review-revert',
        actor: actor.id,
        detail: { suggestionId: id, restored: { tags: out.tags, domain: out.domainLevel1 } }
      })
    } catch (e) {
      results.push({ id, ok: false, error: (e as Error).message })
    }
  }

  return {
    ok: results.every(r => r.ok),
    total: results.length,
    reverted: results.filter(r => r.ok).length,
    failed: results.filter(r => !r.ok).length,
    results
  }
})
