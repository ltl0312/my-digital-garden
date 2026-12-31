import { defineEventHandler, getQuery } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { healthSummary } from '../../../utils/health'

/**
 * 健康聚合总览：`GET /api/admin/health/summary?staleDays=180`
 *
 * 一次请求把「断链 / 图结构 / 待审建议 / 标签别名 / 向量覆盖 / 陈旧笔记」六块拼好，
 * 前端面板只调这一个端点就能画出总览卡，避免六个请求各自算一遍全库。
 *
 * 只读：不写盘、不触发扫描（扫描仍是 broken.post.ts 的显式动作）。
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const staleDays = Math.min(Math.max(1, Number(q.staleDays) || 180), 3650)
  return await healthSummary({ staleDays })
})
