import { createError, defineEventHandler, getQuery } from 'h3'
import { requireAuth } from '../../../utils/auth'
import { relatedNotes } from '../../../utils/embedding'

/**
 * 相关笔记推荐：`GET /api/vault/notes/related?slug=…&limit=6`
 *
 * 走进度：先按语义相似度排序，再对「同目录」的邻居做降权 —— 一篇笔记的邻居如果全在同目录，
 * 推荐就没有增量信息；跨目录的语义邻居才是「你没想到的那条线」。
 *
 * 需要登录（同 semantic.get.ts 的理由）。
 */
export default defineEventHandler(async (event) => {
  await requireAuth(event)
  const q = getQuery(event)
  const slug = typeof q.slug === 'string' ? q.slug.trim().replace(/^\/+/, '') : ''
  const limit = Math.min(Math.max(1, Number(q.limit) || 6), 20)
  if (!slug) {
    throw createError({ statusCode: 400, message: '缺少 slug', data: { code: 'SLUG_REQUIRED' } })
  }
  return { slug, items: await relatedNotes(slug, limit) }
})
