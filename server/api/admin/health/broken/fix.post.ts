import { createError, defineEventHandler, readBody } from 'h3'
import fs from 'fs/promises'
import path from 'path'
import matter from 'gray-matter'
import { requireAdmin } from '../../../../utils/auth'
import { recordAudit } from '../../../../utils/audit-log'
import { prisma } from '../../../../utils/db'
import { invalidateGardenCache } from '../../../../utils/cache'
import { processMarkdownFile } from '../../../../utils/markdown'
import {
  ensureDir,
  isValidNodeName,
  normalizeNoteTitle,
  resolveVaultPath,
  writeMarkdownAtomic
} from '../../../../utils/vault'
import {
  applyRewrite,
  extractWikiTargets,
  findNotesLinkingTo,
  normalizeLinkTarget,
  resolveLinkTargets
} from '../../../../utils/broken-links'

/**
 * 断链修复：`POST /api/admin/health/broken/fix`
 *
 * 巡检只报告「哪个目标不存在」，这个接口负责把不存在的目标**消掉**。四种动作覆盖真实场景：
 *
 *   rewrite  目标写错了 → 把引用笔记里的 `[[坏目标]]` 改成 `[[正确目标]]`（保留显示名）
 *   alias    目标确实是这篇的别名（旧标题、缩写）→ 给宿主笔记追加 frontmatter aliases，
 *            不动引用方 —— 少改 N 篇、语义上也更正确（author 写的是别名，不该被改写）
 *   unlink   这个链接本来就不该存在 → 降级成纯文本，读者不再点进 404
 *   create   确实缺这篇笔记 → 在 vault 里按目标路径建存根（frontmatter 带 aliases），
 *            引用方一个字都不用改，重建后即可解析
 *
 * 落盘口径与手动改笔记完全一致（gray-matter 合并 frontmatter → 原子写 → processMarkdownFile
 * 同步入库 → 失效全站缓存），所以修复完成后**不需要重启、也不需要额外导入**。
 *
 * 安全边界：
 *   - 只改 `data/health/broken.json` 里那份报告的 target（前端从报告里带上来），
 *     但写入前会用 DB + 正文重新复核「哪些笔记真的还引用着它」，不用前端传的 sources 直接信；
 *   - 所有路径都过 `resolveVaultPath`（拒绝 `..` 穿越到 vault 之外）；
 *   - rewrite 的 `to` 必须自身可解析 —— 否则只是把断链换个名字，巡检下次还会报；
 *   - `dryRun: true` 只算不改，前端用它先展示「将改动 N 篇」。
 */

type FixAction = 'rewrite' | 'unlink' | 'alias' | 'create'

interface FixBody {
  target?: unknown
  action?: unknown
  /** rewrite / alias 的目标笔记 slug */
  to?: unknown
  /** 只改这些引用笔记（可选；仍会与真实引用集合求交） */
  sources?: unknown
  dryRun?: unknown
  /** create：落点 slug 与标题（可选，默认按 target 建） */
  create?: { slug?: unknown; title?: unknown }
}

const ACTIONS: FixAction[] = ['rewrite', 'unlink', 'alias', 'create']

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const body = (await readBody(event).catch(() => null)) as FixBody | null
  if (!body || typeof body !== 'object') {
    throw createError({
      statusCode: 400,
      message: '请求体为空',
      data: { code: 'BODY_REQUIRED' }
    })
  }

  const target = normalizeLinkTarget(body.target)
  if (!target) {
    throw createError({
      statusCode: 400,
      message: '缺少 target（断链目标）',
      data: { code: 'TARGET_REQUIRED' }
    })
  }

  const action = body.action as FixAction
  if (!ACTIONS.includes(action)) {
    throw createError({
      statusCode: 400,
      message: `action 只能是 ${ACTIONS.join(' / ')}`,
      data: { code: 'ACTION_INVALID' }
    })
  }

  const dryRun = body.dryRun === true

  // ── 引用方：DB 初筛 + 正文精确复核（前端传的 sources 只作为收窄条件）─────────
  let referrers = await findNotesLinkingTo(target)
  if (Array.isArray(body.sources)) {
    const only = new Set(
      (body.sources as unknown[]).filter((s): s is string => typeof s === 'string')
    )
    if (only.size) referrers = referrers.filter(s => only.has(s))
  }

  const changed: { slug: string; replacements: number }[] = []
  const failed: { slug: string; message: string }[] = []

  /** 读 .md → 交给 mutator 改 → 原子写 → 同步入库 */
  async function editNote(
    slug: string,
    mutator: (raw: string) => { next: string; changed: boolean; count?: number }
  ): Promise<void> {
    const full = resolveVaultPath(`${slug}.md`)
    let raw: string
    try {
      raw = await fs.readFile(full, 'utf-8')
    } catch (e) {
      failed.push({
        slug,
        message:
          (e as NodeJS.ErrnoException)?.code === 'ENOENT'
            ? '磁盘上找不到这个文件（DB 有记录但 vault 里没有）'
            : `读取失败：${(e as Error).message}`
      })
      return
    }
    let result: { next: string; changed: boolean; count?: number }
    try {
      result = mutator(raw)
    } catch (e) {
      failed.push({ slug, message: `改写失败：${(e as Error).message}` })
      return
    }
    if (!result.changed) {
      // 正文里没有这个链接了（可能刚被别的窗口改过）：不算失败，但要能看到
      changed.push({ slug, replacements: 0 })
      return
    }
    if (dryRun) {
      changed.push({ slug, replacements: result.count ?? 1 })
      return
    }
    try {
      await writeMarkdownAtomic(full, result.next)
      await processMarkdownFile(full)
      changed.push({ slug, replacements: result.count ?? 1 })
    } catch (e) {
      failed.push({ slug, message: `写入失败：${(e as Error).message}` })
    }
  }

  /** 把 gray-matter 解析结果写回成文本（frontmatter 走 YAML 序列化，正文原样） */
  function compose(content: string, data: Record<string, unknown>): string {
    return matter.stringify(content, data)
  }

  let resolvedSlug: string | null = null
  let aliasAddedTo: string | null = null
  let createdSlug: string | null = null

  if (action === 'rewrite' || action === 'unlink') {
    let to = ''
    if (action === 'rewrite') {
      to = normalizeLinkTarget(body.to)
      if (!to) {
        throw createError({
          statusCode: 400,
          message: 'rewrite 需要 to（要改成的目标笔记）',
          data: { code: 'TO_REQUIRED' }
        })
      }
      if (to === target) {
        throw createError({
          statusCode: 400,
          message: 'to 与 target 相同，无需修复',
          data: { code: 'TO_SAME_AS_TARGET' }
        })
      }
      const check = await resolveLinkTargets([to])
      if (check.get(to) == null) {
        throw createError({
          statusCode: 400,
          message: `目标「${to}」本身不存在，改过去仍然是断链`,
          data: { code: 'TO_UNRESOLVED', target: to }
        })
      }
    }

    const mode = action === 'rewrite' ? ({ kind: 'rewrite', to } as const) : ({ kind: 'unlink' } as const)

    // 批量改写复用 broken-links 的唯一实现（与规则批量修复同一份循环）
    const outcome = await applyRewrite(target, mode, { referrers, dryRun })
    changed.push(...outcome.changed)
    failed.push(...outcome.failed)
  } else if (action === 'alias') {
    const to = normalizeLinkTarget(body.to)
    if (!to) {
      throw createError({
        statusCode: 400,
        message: 'alias 需要 to（把该别名挂到哪篇笔记上）',
        data: { code: 'TO_REQUIRED' }
      })
    }
    const host = await prisma.note.findUnique({ where: { slug: to }, select: { slug: true } })
    if (!host) {
      throw createError({
        statusCode: 404,
        message: `宿主笔记「${to}」不存在，请先选定一篇真实存在的笔记`,
        data: { code: 'HOST_NOT_FOUND', target: to }
      })
    }
    await editNote(to, (raw) => {
      const parsed = matter(raw)
      const data = { ...(parsed.data as Record<string, unknown>) }
      const current = Array.isArray(data.aliases)
        ? (data.aliases as unknown[]).filter((a): a is string => typeof a === 'string')
        : []
      if (current.includes(target)) return { next: raw, changed: false, count: 0 }
      data.aliases = [...current, target]
      return { next: compose(parsed.content, data), changed: true, count: 1 }
    })
    // 这里 changed 里记的是宿主笔记；单独回传便于前端提示「已给 X 加别名」
    if (changed.some(c => c.slug === to && c.replacements > 0)) aliasAddedTo = to
  } else {
    // create：按目标路径建存根笔记（建出来就解析得到，引用方一个字都不用改）
    const createSlugInput = normalizeLinkTarget(body.create?.slug) || target
    const segments = createSlugInput.split('/').filter(Boolean)
    if (!segments.length) {
      throw createError({
        statusCode: 400,
        message: '新建路径为空',
        data: { code: 'SLUG_REQUIRED' }
      })
    }
    for (const seg of segments) {
      if (!isValidNodeName(seg)) {
        throw createError({
          statusCode: 400,
          message: `路径段「${seg}」不是合法文件名（含 \`/ : ? * < > " |\` 或首尾空白/点号）`,
          data: { code: 'SLUG_INVALID', segment: seg }
        })
      }
    }
    // 与 normalizeVaultRel 同口径：不允许 .. 穿越
    if (segments.includes('..')) {
      throw createError({
        statusCode: 400,
        message: '路径不能包含 ..',
        data: { code: 'SLUG_INVALID' }
      })
    }
    const slug = segments.join('/')
    const full = resolveVaultPath(`${slug}.md`)
    try {
      await fs.access(full)
      throw createError({
        statusCode: 409,
        message: `文件已存在：${slug}.md（可能尚未入库，试试重新扫描）`,
        data: { code: 'NOTE_EXISTS', slug }
      })
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e
    }
    const title = normalizeNoteTitle(
      body.create?.title ?? slug.split('/').pop() ?? slug,
      slug
    )
    const frontmatter: Record<string, unknown> = { title, tags: [] }
    if (title !== target) frontmatter.aliases = [target]
    const stub = [
      `# ${title}`,
      '',
      `> 由断链巡检创建：原链接 \`[[${target}]]\` 指向这里，正文待补充。`,
      ''
    ].join('\n')
    const text = matter.stringify(stub, frontmatter)

    if (dryRun) {
      createdSlug = slug
    } else {
      try {
        await ensureDir(path.dirname(full))
        await writeMarkdownAtomic(full, text)
        await processMarkdownFile(full)
        createdSlug = slug
      } catch (e) {
        throw createError({
          statusCode: 500,
          message: `新建笔记失败：${(e as Error).message}`,
          data: { code: 'CREATE_FAILED', slug }
        })
      }
    }
  }

  if (!dryRun) {
    invalidateGardenCache()
    await recordAudit({
      slug: resolvedSlug ?? target,
      action: 'broken-fix',
      detail: {
        action,
        target,
        to: action === 'rewrite' || action === 'alias' ? normalizeLinkTarget(body.to) : null,
        changed: changed.filter(c => c.replacements > 0).map(c => c.slug),
        failed: failed.map(f => f.slug),
        createdSlug,
        aliasAddedTo
      }
    })
  }

  // ── 修复后自检：目标现在能不能解析？还剩几篇在引用？────────────────────────
  const after = await resolveLinkTargets([target])
  resolvedSlug = after.get(target) ?? null

  // 残留引用以**磁盘正文**复核：DB content 由 processMarkdownFile 同步，但写入失败的笔记
  // 会留在 DB 里带着旧链接，只看 DB 会给出「已清空」的假好消息。
  let lingering: string[] = []
  if (dryRun) {
    lingering = referrers
  } else {
    const left = await findNotesLinkingTo(target)
    const checked = await Promise.all(
      left.map(async (slug) => {
        try {
          const raw = await fs.readFile(resolveVaultPath(`${slug}.md`), 'utf-8')
          return extractWikiTargets(matter(raw).content).includes(target) ? slug : null
        } catch {
          return null
        }
      })
    )
    lingering = checked.filter((s): s is string => !!s)
  }

  return {
    ok: failed.length === 0,
    action,
    target,
    dryRun,
    resolvedSlug,
    aliasAddedTo,
    createdSlug,
    changed,
    failed,
    remainingReferrers: lingering.length,
    lingering,
    /** 前端据此决定是否提示「已修复，重新扫描确认」 */
    needsRescan: !dryRun && failed.length === 0
  }
})
