import { defineEventHandler, readBody } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { backfillEmbeddings, EMBED_DIM, EMBED_MODEL } from '../../../utils/embedding'
import { recordAudit } from '../../../utils/audit-log'

/**
 * 向量索引回填：`POST /api/admin/embeddings/backfill`
 *
 * body: `{ limit?: number, force?: boolean }`
 *
 * 增量优先：已有 NoteEmbedding 且内容 hash 未变的笔记直接跳过，所以这个端点可以反复调用，
 * 每次都只补「新增 / 改过 / 从没建过」的那些。`force: true` 才全量重算（换 embedding 实现时用）。
 *
 * 一次请求有 `limit` 上限（默认 200）是刻意的：2378 篇全量要几十秒，放在 HTTP 请求里会超时。
 * 返回里的 `remaining` 就是还没处理的篇数，前端循环调用直到 0（或交给 Nitro task 后台跑）。
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const body = (await readBody(event).catch(() => null)) as { limit?: unknown; force?: unknown } | null
  const limit = Math.min(Math.max(1, Number(body?.limit) || 200), 2000)
  const force = body?.force === true

  const result = await backfillEmbeddings({ limit, force })

  if (result.written > 0) {
    await recordAudit({
      slug: '*',
      action: 'embed-backfill',
      detail: { ...result, model: EMBED_MODEL, dim: EMBED_DIM, force }
    })
  }

  return { ok: result.failed === 0, model: EMBED_MODEL, dim: EMBED_DIM, force, ...result }
})
