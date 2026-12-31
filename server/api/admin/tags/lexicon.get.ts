import { defineEventHandler, getQuery } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/db'
import { listAliases } from '../../../utils/tag-alias'

/**
 * 标签词表司南：`GET /api/admin/tags/lexicon?limit=200`
 *
 * 目的不是「列出标签」，而是让词表的**健康度**一眼可见：
 *   - 规模：多少标签、多少篇打标、平均每篇几个标签
 *   - 结构：带命名空间的标签占比（命名空间合规率）、各命名空间承载了多少标签用量
 *   - 长尾：只被用过 1 次的标签占多少（长尾过高说明随手造词）
 *   - 合并候选：归一化后（小写、去空格/下划线/连字符/中点）撞车的标签 —— 这些是最省力的清理目标
 *
 * 只读统计，不改任何数据；真正合并走 aliases.post.ts（写 TagAlias + 后续 apply 时按 canonical 归一）。
 */
function foldName(name: string): string {
  return name.toLowerCase().replace(/[\s_\-·]+/g, '')
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const limit = Math.min(Math.max(1, Number(q.limit) || 200), 2000)

  const [totalNotes, taggedRows, usageRows, tagMeta] = await Promise.all([
    prisma.note.count(),
    prisma.noteTag.groupBy({ by: ['noteId'], _count: { _all: true } }),
    prisma.noteTag.groupBy({ by: ['tagId'], _count: { _all: true } }),
    prisma.tag.findMany({ select: { id: true, name: true } })
  ])

  const nameById = new Map(tagMeta.map(t => [t.id, t.name] as const))
  // 显式标注元素类型：Prisma groupBy 的联合返回类型会把 name 推成 string | number，
  // 后面所有字符串操作都会被它带崩，这里一次性收口成 { name: string; count: number }
  const usages: { name: string; count: number }[] = usageRows
    .map(r => ({ name: String(nameById.get(r.tagId) ?? r.tagId), count: Number(r._count._all) }))
    .filter(u => u.name.length > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

  const namespaced = usages.filter(u => u.name.includes('/'))
  const bare = usages.filter(u => !u.name.includes('/'))
  const longTail = usages.filter(u => u.count === 1)

  const nsMap = new Map<string, { tags: number; usages: number }>()
  for (const u of namespaced) {
    const ns = u.name.split('/')[0] ?? ''
    const cur = nsMap.get(ns) ?? { tags: 0, usages: 0 }
    cur.tags += 1
    cur.usages += u.count
    nsMap.set(ns, cur)
  }

  const clusters = new Map<string, { name: string; count: number }[]>()
  for (const u of usages) {
    const key = foldName(u.name)
    if (!key) continue
    const list = clusters.get(key) ?? []
    list.push(u)
    clusters.set(key, list)
  }
  const mergeCandidates = [...clusters.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([, list]) => {
      const sorted = [...list].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      return {
        canonical: sorted[0]!.name,
        canonicalCount: sorted[0]!.count,
        variants: sorted.slice(1).map(v => ({ name: v.name, count: v.count }))
      }
    })
    .sort((a, b) => b.variants.length - a.variants.length)

  const taggedNotes = taggedRows.length
  const tagUses = usages.reduce((sum, u) => sum + u.count, 0)

  return {
    notes: {
      total: totalNotes,
      tagged: taggedNotes,
      untagged: totalNotes - taggedNotes,
      avgTagsPerNote: taggedNotes ? Number((tagUses / taggedNotes).toFixed(2)) : 0
    },
    tags: {
      distinct: usages.length,
      usages: tagUses,
      namespaced: namespaced.length,
      bare: bare.length,
      /** 命名空间合规率（带命名空间的标签占比） */
      namespaceRatio: usages.length ? Number((namespaced.length / usages.length).toFixed(3)) : 0
    },
    namespaces: [...nsMap.entries()]
      .map(([name, v]) => ({ name, tags: v.tags, usages: v.usages }))
      .sort((a, b) => b.usages - a.usages),
    longTail: {
      tags: longTail.length,
      ratio: usages.length ? Number((longTail.length / usages.length).toFixed(3)) : 0,
      samples: longTail.slice(0, 30).map(t => t.name)
    },
    top: usages.slice(0, limit),
    mergeCandidates: mergeCandidates.slice(0, 100),
    aliases: await listAliases(200)
  }
})
