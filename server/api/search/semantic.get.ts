import { defineEventHandler, getQuery } from 'h3'
import { requireAuth } from '../../utils/auth'
import { semanticSearch } from '../../utils/embedding'

/**
 * 语义搜索：`GET /api/search/semantic?q=…&limit=10`
 *
 * 与关键词搜索并存，不替代它：关键词命中要精确，语义命中要「意思相近但用词不同」。
 * 向量是本地的 hash-512（见 embedding.ts），无外部依赖；未建索引时返回空列表 + `indexed: 0`，
 * 前端据此提示「先跑一次向量回填」。
 *
 * 需要登录：索引里含未发布笔记的标题，不能对匿名请求暴露。
 */
export default defineEventHandler(async (event) => {
  await requireAuth(event)
  const q = getQuery(event)
  const query = typeof q.q === 'string' ? q.q.trim() : ''
  const limit = Math.min(Math.max(1, Number(q.limit) || 10), 50)
  // 统一形状：始终 `{ query, items }`。曾经空 q 返回对象、有结果返回裸数组，
  // 前端按 `{ items }` 取就永远空 —— 真机验证时发现，两个分支必须同形状。
  if (!query) return { query, items: [] }
  const items = await semanticSearch(query, limit)
  return { query, items }
})
