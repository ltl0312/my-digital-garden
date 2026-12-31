import { defineEventHandler, getQuery } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { graphHealth } from '../../../utils/health'

/**
 * 图结构体检：`GET /api/admin/health/graph?limit=50&hubMin=30`
 *
 *   orphans   入链 = 0 且出链 = 0：写出来没人指、也不指别人（内容孤岛）
 *   deadEnds  只进不出：读者走到这里就断了，没有任何延伸路径
 *   hubs      入链 >= hubMin：过度枢纽（真正该拆的是这些，它们稀释了入口密度）
 *
 * `limit` 只是每类返回条数上限（排序后截断），统计值 `counts` 永远是全量。
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const limit = Math.min(Math.max(1, Number(q.limit) || 50), 200)
  const hubMin = Math.min(Math.max(3, Number(q.hubMin) || 30), 1000)
  return await graphHealth({ limit, hubMin })
})
