import { defineEventHandler, getQuery } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { knowledgeGaps } from '../../../utils/health'

/**
 * 知识缺口：`GET /api/admin/health/gaps?limit=20`
 *
 * 把断链目标按 foldKey 归并成「簇」——同一个概念被不同写法引用多次（`Redis 集群` /
 * `redis集群` / `Redis-集群`）说明它**确实缺一篇**，而不是笔误。每簇带上引用它的笔记，
 * 便于决定「新建存根」还是「改链到已有笔记」。
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const limit = Math.min(Math.max(1, Number(q.limit) || 20), 100)
  return { items: await knowledgeGaps(limit) }
})
