import fs from 'node:fs/promises'
import matter from 'gray-matter'
import { createError, defineEventHandler, readBody } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/db'
import { llmJson, llmStatus } from '../../../utils/llm'
import { processMarkdownFile } from '../../../utils/markdown'
import { invalidateGardenCache } from '../../../utils/cache'
import { recordAudit } from '../../../utils/audit-log'
import { isValidNodeName, resolveVaultPath, writeMarkdownAtomic } from '../../../utils/vault'

/**
 * 目录级 MOC 索引生成：`POST /api/admin/moc/generate`
 *
 * body: `{ dir: string, write?: boolean, overwrite?: boolean, useLlm?: boolean }`
 *
 * 为什么要有它：全库 2378 篇、单个领域上百篇，手写索引一天就过期。这里按「目录 → 子目录」
 * 聚合出一个真实可点的入口页：每条都带阅读时长，按子目录分节，标题就是笔记标题。
 *
 * 三条硬约束：
 *   · 默认 **不写盘**（write 缺省 false），先返回 markdown 预览让人看一眼；
 *   · 目标文件已存在时必须显式 overwrite，索引页不是随便覆盖的东西；
 *   · 索引页自己带 `type/moc` 标签，后续统计能把它从「知识内容」里摘出去。
 *
 * LLM 只负责写开头那段综述（`useLlm` 开启且已配置时），分节与条目永远由确定性代码生成 ——
 * 索引页的链接正确性不能交给模型。
 */
interface MocBody {
  dir?: unknown
  write?: unknown
  overwrite?: unknown
  useLlm?: unknown
}

const MOC_TAG = 'type/moc'

export default defineEventHandler(async (event) => {
  const actor = await requireAdmin(event)
  const body = (await readBody(event).catch(() => null)) as MocBody | null
  const dirRaw = typeof body?.dir === 'string' ? body.dir.trim() : ''
  if (!dirRaw) {
    throw createError({ statusCode: 400, message: '缺少 dir', data: { code: 'DIR_REQUIRED' } })
  }
  const dir = dirRaw.replace(/^\/+|\/+$/g, '')
  const write = body?.write === true
  const overwrite = body?.overwrite === true
  const useLlm = body?.useLlm === true

  const notes = await prisma.note.findMany({
    where: { isPublished: true, slug: { startsWith: `${dir}/` } },
    select: { slug: true, title: true, summary: true, readingTime: true, domainLevel1: true },
    orderBy: { slug: 'asc' }
  })
  if (!notes.length) {
    throw createError({ statusCode: 404, message: '该目录下没有已发布笔记', data: { code: 'EMPTY_DIR' } })
  }

  const label = dir.split('/').pop() || dir
  const groups = new Map<string, typeof notes>()
  for (const n of notes) {
    const rel = n.slug.slice(dir.length + 1)
    const seg = rel.includes('/') ? rel.split('/')[0]! : '（本层）'
    const list = groups.get(seg) ?? []
    list.push(n)
    groups.set(seg, list)
  }
  const ordered = [...groups.entries()].sort((a, b) => {
    if (a[0] === '（本层）') return -1
    if (b[0] === '（本层）') return 1
    return b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh')
  })

  const domains = [...new Set(notes.map(n => n.domainLevel1).filter((d): d is string => !!d))]
  const totalMinutes = notes.reduce((sum, n) => sum + (n.readingTime || 0), 0)

  let intro = ''
  if (useLlm) {
    const info = await llmStatus()
    if (info.enabled) {
      const catalog = ordered
        .map(([seg, list]) => `${seg}（${list.length} 篇）：${list.slice(0, 8).map(n => n.title).join('、')}`)
        .join('\n')
      const res = await llmJson<{ intro: string }>(
        '你在为一个个人知识库写目录索引的导语。只输出 JSON：{"intro": "..."}。intro 用 2-3 句中文说明这个目录大致覆盖什么、适合什么场景查阅，不要罗列篇名，不要吹捧，不要用「本文将」。',
        `目录：${dir}\n领域：${domains.join('、') || '未标注'}\n篇数：${notes.length}\n子目录概览：\n${catalog}`,
        { maxTokens: 400, timeoutMs: 20000 }
      )
      if (res && typeof res.intro === 'string') intro = res.intro.trim()
    }
  }

  const stamp = new Date().toISOString().slice(0, 10)
  const lines: string[] = []
  lines.push('---')
  lines.push(`title: ${JSON.stringify(`${label} · 目录索引`)}`)
  lines.push(`tags: [${JSON.stringify(MOC_TAG)}]`)
  lines.push('---')
  lines.push('')
  lines.push(`# ${label} · 目录索引`)
  lines.push('')
  lines.push(`> 由拾光自动生成于 ${stamp}；共 ${notes.length} 篇，约 ${totalMinutes} 分钟阅读量。`)
  lines.push('')
  if (intro) {
    lines.push(intro)
    lines.push('')
  }
  for (const [seg, list] of ordered) {
    lines.push(`## ${seg}（${list.length} 篇）`)
    lines.push('')
    for (const n of list) {
      const base = n.slug.split('/').pop() || n.slug
      const tail = n.readingTime ? ` — ${n.readingTime} 分钟` : ''
      lines.push(`- [[${base}|${n.title}]]${tail}`)
    }
    lines.push('')
  }

  const markdown = `${lines.join('\n').replace(/\n+$/, '')}\n`
  const targetSlug = `${dir}/MOC-${label}`
  const fileName = `MOC-${label}.md`
  if (!isValidNodeName(fileName)) {
    throw createError({ statusCode: 400, message: `目录名不适合做文件名：${label}`, data: { code: 'BAD_DIR_NAME' } })
  }
  const full = resolveVaultPath(`${targetSlug}.md`)

  let exists = false
  try {
    await fs.access(full)
    exists = true
  } catch {
    exists = false
  }

  if (!write) {
    return { ok: true, write: false, targetSlug, exists, notes: notes.length, groups: ordered.length, markdown }
  }
  if (exists && !overwrite) {
    throw createError({
      statusCode: 409,
      message: '索引页已存在；要覆盖请传 overwrite: true',
      data: { code: 'MOC_EXISTS', targetSlug }
    })
  }

  await writeMarkdownAtomic(full, markdown)
  await processMarkdownFile(full)
  invalidateGardenCache()
  await recordAudit({
    slug: targetSlug,
    action: 'patch',
    actor: actor.id,
    detail: { via: 'moc-generate', dir, notes: notes.length, groups: ordered.length, overwritten: exists }
  })

  return {
    ok: true,
    write: true,
    targetSlug,
    overwritten: exists,
    notes: notes.length,
    groups: ordered.length,
    intro: Boolean(intro)
  }
})
