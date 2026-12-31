import { createError, defineEventHandler, readBody } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { removeAlias, setAlias } from '../../../utils/tag-alias'

/**
 * 维护同义标签表：`POST /api/admin/tags/aliases`
 *
 * body:
 *   `{ alias: 'redis集群', canonical: '数据库/Redis 集群' }`  建立 / 更新映射
 *   `{ alias: 'redis集群', remove: true }`                     删除映射
 *
 * 只改映射表，**不改已写入笔记的 frontmatter**：老笔记上的同义写法留到下次审核复审或
 * 批量 apply 时按 canonical 归一。这样一次误操作不会污染 2378 篇文件，撤销只需删一行映射。
 *
 * setAlias 内部做链式解析与成环检测（a→b→a 直接抛错），actor 记进 TagAlias.createdBy 与审计。
 */
interface AliasBody {
  alias?: unknown
  canonical?: unknown
  remove?: unknown
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const body = (await readBody(event).catch(() => null)) as AliasBody | null
  if (!body || typeof body !== 'object') {
    throw createError({ statusCode: 400, message: '请求体为空', data: { code: 'BODY_REQUIRED' } })
  }

  const alias = typeof body.alias === 'string' ? body.alias.trim() : ''
  if (!alias) {
    throw createError({ statusCode: 400, message: '缺少 alias', data: { code: 'ALIAS_REQUIRED' } })
  }

  if (body.remove === true) {
    const removed = await removeAlias(alias, 'admin')
    if (!removed) {
      throw createError({
        statusCode: 404,
        message: `没有这条映射：${alias}`,
        data: { code: 'ALIAS_NOT_FOUND', alias }
      })
    }
    return { ok: true, removed: alias }
  }

  const canonical = typeof body.canonical === 'string' ? body.canonical.trim() : ''
  if (!canonical) {
    throw createError({
      statusCode: 400,
      message: '缺少 canonical（要归并到的规范标签名）',
      data: { code: 'CANONICAL_REQUIRED' }
    })
  }
  if (canonical === alias) {
    throw createError({
      statusCode: 400,
      message: 'alias 与 canonical 相同，无需映射',
      data: { code: 'ALIAS_SELF' }
    })
  }

  try {
    const alias_ = await setAlias({ alias, canonical, actor: 'admin' })
    return { ok: true, alias: alias_ }
  } catch (e) {
    throw createError({
      statusCode: 400,
      message: (e as Error).message,
      data: { code: 'ALIAS_INVALID' }
    })
  }
})
