import fs from 'fs/promises'
import path from 'path'
import matter from 'gray-matter'
import { prisma } from './db'
import { processMarkdownFile } from './markdown'
import { resolveVaultPath, writeMarkdownAtomic } from './vault'

/**
 * 断链巡检的唯一实现处（扫描 / 读取 / 改写共用）
 *
 * 历史：`[[目标]]` 的三级解析（精确 slug → basename → aliases）原先在
 * `server/utils/markdown.ts` 的私有 `resolveTargetSlugs` 里写了一份，
 * `server/api/admin/health/broken.post.ts` 又复制了一份。第三份（修复）如果
 * 再复制，就会出现「巡检说断了、修复写进另一个目标」「修复完再巡检还是断」
 * 这类自相矛盾——所以这次把解析口径收敛到本模块，巡检、修复、候选推荐三方共用。
 *
 * 语义锁：任何一级匹配规则变化（例如新增「按 frontmatter title 匹配」）只改这里，
 * 否则 markdown.ts 渲染出的链接与巡检结论会不一致。
 */

/** wiki 链接：`[[a]]` / `[[a|b]]`（与 markdown.ts 的 wikiLinkRegex 同形） */
export const WIKI_LINK_RE = /\[\[(.*?)(?:\|(.*?))?\]\]/g

/** 巡检结果落盘路径：只写 data/ 之下（契约要求） */
export function brokenReportPath(): string {
  return path.join(process.cwd(), 'data', 'health', 'broken.json')
}

export interface BrokenSource {
  slug: string
  title: string
}

export interface BrokenItem {
  target: string
  count: number
  sources: BrokenSource[]
}

export interface BrokenReport {
  scannedAt: string | null
  items: BrokenItem[]
  total: number
}

/**
 * 归一化一个写入方/链接方给出的目标：
 * 去空白、去 `[[ ]]` 残留、去 `.md` 后缀、去首尾 `/`、去 `#锚点`。
 * `[[笔记#小节]]` 的锚点不参与目标解析（与渲染侧一致：锚点只是页内跳转）。
 */
export function normalizeLinkTarget(raw: unknown): string {
  let t = typeof raw === 'string' ? raw.trim() : ''
  t = t.replace(/^\[+|\]+$/g, '').trim()
  const hash = t.indexOf('#')
  if (hash >= 0) t = t.slice(0, hash).trim()
  t = t.replace(/\.md$/i, '')
  t = t.replace(/^\/+|\/+$/g, '')
  return t
}

/**
 * 去掉围栏代码块与行内代码，只留散文部分。
 *
 * 为什么必须先剥：`list[[1, 2], [3, 4]]`、shell 的 `[[ -v cfg[tls] ]]`、正则里的 `[[...`
 * 都会被双链正则当成链接目标，真机一扫 213 条断链里 200 多条是代码片段 —— 这种「断链」
 * 修无可修。剥掉代码后剩下的才是「文档链接」语义下的输入。
 */
function stripCodeSpans(markdown: string): string {
  const kept: string[] = []
  let fenceCh = ''
  let fenceLen = 0
  for (const line of markdown.split('\n')) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    const marker = m?.[1] ?? ''
    if (fenceCh) {
      // 结束围栏须同字符且不短于开启围栏（CommonMark 语义）
      if (marker && marker[0] === fenceCh && marker.length >= fenceLen) {
        fenceCh = ''
        fenceLen = 0
      }
      kept.push('')
      continue
    }
    if (marker) {
      fenceCh = marker[0] ?? ''
      fenceLen = marker.length
      kept.push('')
      continue
    }
    kept.push(line.replace(/`[^`\n]*`/g, ''))
  }
  return kept.join('\n')
}

/** 从正文提取 wiki 链接目标（同一篇内去重：count 口径 = 引用该目标的笔记篇数） */
export function extractWikiTargets(content: string): string[] {
  const targets = new Set<string>()
  const re = new RegExp(WIKI_LINK_RE.source, 'g')
  const prose = stripCodeSpans(content)
  let m: RegExpExecArray | null
  while ((m = re.exec(prose)) !== null) {
    const target = normalizeLinkTarget(m[1])
    if (target) targets.add(target)
  }
  return [...targets]
}

/**
 * 三级目标解析：① 精确 slug；② basename；③ aliases。
 * 返回 Map<target, 真实 slug | null>，null = 解析失败 = 断链。
 */
export async function resolveLinkTargets(
  targets: string[]
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>()
  const unique = [...new Set(targets.map(normalizeLinkTarget))].filter(Boolean)
  if (!unique.length) return map

  const exact = await prisma.note.findMany({
    where: { slug: { in: unique } },
    select: { slug: true }
  })
  const exactSet = new Set(exact.map(n => n.slug))
  for (const t of unique) map.set(t, exactSet.has(t) ? t : null)
  const rest1 = unique.filter(t => !exactSet.has(t))
  if (!rest1.length) return map

  const byBasename = await prisma.note.findMany({
    where: { OR: rest1.map(t => ({ slug: { endsWith: `/${t}` } })) },
    select: { slug: true }
  })
  const basenameMap = new Map<string, string>()
  for (const n of byBasename) {
    const base = n.slug.split('/').pop() ?? ''
    if (base && !basenameMap.has(base)) basenameMap.set(base, n.slug)
  }
  for (const t of rest1) {
    const hit = basenameMap.get(t)
    if (hit) map.set(t, hit)
  }
  const rest2 = rest1.filter(t => !basenameMap.has(t))
  if (!rest2.length) return map

  const byAlias = await prisma.note.findMany({
    where: { OR: rest2.map(t => ({ metadata: { path: ['aliases'], array_contains: [t] } })) },
    select: { slug: true, metadata: true }
  })
  const aliasOwners = new Map<string, string>()
  for (const n of byAlias) {
    const meta = n.metadata as { aliases?: unknown } | null
    const aliases = Array.isArray(meta?.aliases) ? meta.aliases : []
    for (const a of aliases) {
      if (typeof a === 'string' && rest2.includes(a) && !aliasOwners.has(a)) {
        aliasOwners.set(a, n.slug)
      }
    }
  }
  for (const t of rest2) map.set(t, aliasOwners.get(t) ?? null)
  return map
}

export type RewriteMode = { kind: 'rewrite'; to: string } | { kind: 'unlink' }

/**
 * 把正文里指向 `from` 的 wiki 链接改写掉。
 * - rewrite：`[[from]]` → `[[to]]`，`[[from|显示名]]` → `[[to|显示名]]`（保留作者的显示文本）
 * - unlink ：降级为纯文本，优先用作者写的显示名，否则用目标最后一段（避免正文里出现 `a/b/c` 这种路径噪声）
 */
export function rewriteWikiLinks(
  content: string,
  from: string,
  mode: RewriteMode
): { content: string; count: number } {
  let count = 0
  const re = new RegExp(WIKI_LINK_RE.source, 'g')
  const out = content.replace(re, (whole, rawTarget: string, rawDisplay?: string) => {
    const target = normalizeLinkTarget(rawTarget)
    if (!target || target !== from) return whole
    count += 1
    const display = (rawDisplay ?? '').trim()
    if (mode.kind === 'rewrite') {
      return display ? `[[${mode.to}|${display}]]` : `[[${mode.to}]]`
    }
    return display || target.split('/').pop() || target
  })
  return { content: out, count }
}

/** 原子写巡检结果（读侧不能读到写了一半的 JSON） */
export async function writeBrokenReport(report: BrokenReport): Promise<void> {
  const file = brokenReportPath()
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  await fs.writeFile(tmp, JSON.stringify(report, null, 2), 'utf-8')
  await fs.rename(tmp, file)
}

/**
 * 读巡检结果。文件不存在返回 `{ report: null }`（= 从未巡检，不是错误）；
 * JSON 损坏返回 `{ corrupt: true }`（调用方决定是 500 还是重新扫描）。
 */
export async function readBrokenReport(): Promise<{
  report: BrokenReport | null
  corrupt: boolean
}> {
  let raw: string
  try {
    raw = await fs.readFile(brokenReportPath(), 'utf-8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { report: null, corrupt: false }
    throw e
  }
  try {
    const parsed = JSON.parse(raw) as Partial<BrokenReport>
    const items = Array.isArray(parsed.items) ? (parsed.items as BrokenItem[]) : []
    return {
      report: {
        scannedAt: typeof parsed.scannedAt === 'string' ? parsed.scannedAt : null,
        items,
        total: typeof parsed.total === 'number' ? parsed.total : items.length
      },
      corrupt: false
    }
  } catch {
    return { report: null, corrupt: true }
  }
}

/** 找出所有仍包含指向 `target` 的双链的笔记（DB 初筛 + 正文精确复核） */
export async function findNotesLinkingTo(target: string): Promise<string[]> {
  const rows = await prisma.note.findMany({
    where: { content: { contains: `[[${target}` } },
    select: { slug: true, content: true }
  })
  return rows.filter(r => extractWikiTargets(r.content).includes(target)).map(r => r.slug)
}

export interface RewriteOutcome {
  changed: { slug: string; replacements: number }[]
  failed: { slug: string; message: string }[]
}

/**
 * 把「指向 target 的双链」批量改写成 mode 描述的新形态（改目标 / 降级纯文本）。
 *
 * 这是**唯一的批量改写实现**：手动修复（fix.post.ts）与规则批量修复（autofix.post.ts）
 * 都走这里，避免两份循环各自漏掉「dryRun 不写盘」「写盘后同步入库」「单篇失败不中断」。
 *
 * 逐篇独立处理：任何一篇读不出来/写不进去都只记进 failed，不影响其它篇。
 */
export async function applyRewrite(
  target: string,
  mode: RewriteMode,
  opts: { referrers?: string[]; dryRun?: boolean } = {}
): Promise<RewriteOutcome> {
  const referrers = opts.referrers ?? (await findNotesLinkingTo(target))
  const dryRun = opts.dryRun === true
  const changed: RewriteOutcome['changed'] = []
  const failed: RewriteOutcome['failed'] = []

  for (const slug of referrers) {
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
      continue
    }

    let next: string
    let count: number
    try {
      const parsed = matter(raw)
      const rewritten = rewriteWikiLinks(parsed.content, target, mode)
      if (!rewritten.count) {
        // 链接只出现在 frontmatter / 代码块之类正文外的地方：不动文件，报 0
        changed.push({ slug, replacements: 0 })
        continue
      }
      next = matter.stringify(rewritten.content, parsed.data as Record<string, unknown>)
      count = rewritten.count
    } catch (e) {
      failed.push({ slug, message: `改写失败：${(e as Error).message}` })
      continue
    }

    if (dryRun) {
      changed.push({ slug, replacements: count })
      continue
    }
    try {
      await writeMarkdownAtomic(full, next)
      await processMarkdownFile(full)
      changed.push({ slug, replacements: count })
    } catch (e) {
      failed.push({ slug, message: `写入失败：${(e as Error).message}` })
    }
  }

  return { changed, failed }
}

/** 每批扫描条数：控制单次 IN 查询的参数规模与内存峰值 */
export const SCAN_BATCH_SIZE = 100

/**
 * 扫描时跳过的来源目录前缀。
 *
 * 模板文件里的 `[[同一 MOC 下的上游依赖节点]]` 是给作者替换的**占位符**，
 * 它们天然解析不到笔记；把它们算成断链，会让每次巡检都固定带 3~5 条噪声，
 * 还会淹没真正需要修的实体断链。模板本身仍在库内、仍可阅读，只是不参与健康度统计。
 */
export const SCAN_SKIP_PREFIXES = ['KnowledgeBase/05_Templates/'] as const
/** 每个断链目标最多记录的来源笔记数（全量列出来会把响应与报告撑爆） */
export const SCAN_SOURCES_LIMIT = 10

/**
 * 扫描全库已发布笔记的 wiki 链接，返回断链汇总报告（不落盘）。
 *
 * 为什么单独抽出来：巡检端点（broken.post.ts）与定时任务（server/tasks/health/scan.ts）
 * 必须跑**同一份**扫描 —— 否则手动扫描与后台定时会给出两份口径不同的报告，趋势统计立刻失真。
 * 落盘由调用方决定（端点直接写，任务还要先归档上一次快照）。
 */
export async function scanBrokenLinks(): Promise<
  BrokenReport & { scanned: number; skippedSources: number }
> {
  // target → { count: 引用次数, sources: slug → title }
  const agg = new Map<string, { count: number; sources: Map<string, string> }>()
  // 键集分页（按 id 游标）而不是 skip/offset：巡检经常和 watcher 入库并行，
  // skip 窗口在集合变动时会整体错位，导致某些笔记这轮没扫到、下一轮才冒出来。
  // 真实踩过：同一份库、同一份代码，两次扫描给出 9 条和 8 条两种结果，且各自都「看起来确定」。
  let cursor: string | null = null
  let scanned = 0
  let skippedSources = 0

  /** 巡检分页的行形状（显式标注，避免 id 游标与行类型互相推断）。 */
  type ScanRow = { id: string; slug: string; content: string }

  for (;;) {
    // 显式标注行类型：cursor 由 batch 推出、batch 的 where 又用 cursor，
    // 不标注会让 TS 判定为循环推断（TS7022），并连带 batch.map 的回调全变 any。
    const batch: ScanRow[] = await prisma.note.findMany({
      where: cursor ? { isPublished: true, id: { gt: cursor } } : { isPublished: true },
      select: { id: true, slug: true, content: true },
      orderBy: { id: 'asc' },
      take: SCAN_BATCH_SIZE
    })
    const last: ScanRow | undefined = batch[batch.length - 1]
    if (!last) break
    cursor = last.id
    scanned += batch.length

    // 来源笔记标题：单独一次窄查询，避免把 title 塞进上面的扫描 select
    const titles = new Map<string, string>()
    const titleRows = await prisma.note.findMany({
      where: { slug: { in: batch.map(n => n.slug) } },
      select: { slug: true, title: true }
    })
    for (const row of titleRows) titles.set(row.slug, row.title)

    const skipped = batch.filter(n => SCAN_SKIP_PREFIXES.some(p => n.slug.startsWith(p)))
    skippedSources += skipped.length
    const perNote = batch
      .filter(n => !SCAN_SKIP_PREFIXES.some(p => n.slug.startsWith(p)))
      .map(n => ({ slug: n.slug, targets: extractWikiTargets(n.content) }))
    const allTargets = new Set<string>()
    for (const n of perNote) for (const t of n.targets) allTargets.add(t)

    const resolved = await resolveLinkTargets([...allTargets])

    for (const n of perNote) {
      for (const target of n.targets) {
        if (resolved.get(target) != null) continue
        const entry = agg.get(target) ?? { count: 0, sources: new Map<string, string>() }
        entry.count += 1
        if (!entry.sources.has(n.slug)) entry.sources.set(n.slug, titles.get(n.slug) ?? n.slug)
        agg.set(target, entry)
      }
    }
  }

  const items = [...agg.entries()]
    .map(([target, v]) => ({
      target,
      count: v.count,
      sources: [...v.sources.entries()]
        .slice(0, SCAN_SOURCES_LIMIT)
        .map(([slug, title]) => ({ slug, title }))
    }))
    // count 降序；并列按目标名升序 —— 同一份库两次巡检必须得到同一份顺序（便于 diff 与趋势比对）
    .sort((a, b) => b.count - a.count || a.target.localeCompare(b.target))

  return {
    scannedAt: new Date().toISOString(),
    items,
    total: items.length,
    scanned,
    skippedSources
  }
}
