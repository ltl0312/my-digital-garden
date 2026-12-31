import { defineEventHandler, getQuery } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { listAliases } from '../../../utils/tag-alias'

/**
 * 同义标签表：`GET /api/admin/tags/aliases?limit=500`
 *
 * 表本身只是 `alias → canonical`，但它是「标签收敛」的唯一真相源：
 * 建议生成与审核写入时都会先过 canonicalOf()，所以表里有映射，同义写法就不会再分裂成两个标签。
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const limit = Math.min(Math.max(1, Number(q.limit) || 500), 5000)
  return { aliases: await listAliases(limit) }
})
