import { defineEventHandler, getQuery } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { staleNotes } from '../../../utils/health'

/**
 * 陈旧度：`GET /api/admin/health/stale?days=180&limit=100`
 *
 * 口径：`reviewedAt`（人工确认过）为空时退回 `updatedAt`，早于 now-days 天的笔记。
 * 只是「该看一眼」的提示，不改任何数据；确认过之后再打标记（见 notes 的 reviewedAt 端点）。
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const days = Math.min(Math.max(1, Number(q.days) || 180), 3650)
  const limit = Math.min(Math.max(1, Number(q.limit) || 100), 500)
  return { days, items: await staleNotes({ days, limit }) }
})
