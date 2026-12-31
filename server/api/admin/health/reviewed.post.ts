import { createError, defineEventHandler, readBody } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/db'
import { recordAudit } from '../../../utils/audit-log'

/**
 * 标记「已复核」：`POST /api/admin/health/reviewed`
 *
 * body: `{ slugs: string[], clear?: boolean }`
 *
 * `reviewedAt` 与 `updatedAt` 是两件事：
 *   updatedAt  改个错别字就会跳 —— 它回答「文件什么时候动过」
 *   reviewedAt 只有人真正读过一遍才会写 —— 它回答「内容还有人担保吗」
 *
 * 陈旧度（stale.get.ts）优先看 reviewedAt，没有才退回 updatedAt。所以这个端点是让
 * 「我知道它旧但它是对的」这类笔记不再反复出现在待看列表里的唯一出口。
 *
 * `clear: true` 撤销复核标记（内容大改之后想让笔记重新进入待看队列时用）。
 */
interface ReviewedBody {
  slugs?: unknown
  clear?: unknown
}

export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event)
  const body = (await readBody(event).catch(() => null)) as ReviewedBody | null
  const slugs = Array.isArray(body?.slugs)
    ? [...new Set((body?.slugs as unknown[]).filter((s): s is string => typeof s === 'string' && s.trim().length > 0))]
    : []
  if (!slugs.length) {
    throw createError({ statusCode: 400, message: '缺少 slugs', data: { code: 'SLUGS_REQUIRED' } })
  }

  const clear = body?.clear === true
  const when = clear ? null : new Date()

  const updated = await prisma.note.updateMany({
    where: { slug: { in: slugs } },
    data: { reviewedAt: when }
  })

  for (const slug of slugs) {
    await recordAudit({
      slug,
      action: clear ? 'review-revert' : 'review',
      actor: actor.id,
      detail: { reviewedAt: when ? when.toISOString() : null, via: 'manual-mark' }
    })
  }

  return { ok: true, matched: updated.count, requested: slugs.length, reviewedAt: when }
})
