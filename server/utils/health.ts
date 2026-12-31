import fs from 'node:fs/promises'
import path from 'node:path'
import { prisma } from './db'
import { brokenReportPath, readBrokenReport, type BrokenReport } from './broken-links'

/**
 * 知识库健康度 —— 断链趋势、孤儿/死胡同/枢纽、陈旧笔记、知识缺口、总览。
 *
 * 这些指标全部是**派生视图**：随时可从 Note / NoteLink / broken.json 重算，
 * 因此不建表（除了断链历史快照，那是有意保留的时序证据，落 data/health/history）。
 *
 * 为什么趋势要留历史文件：断链的绝对数量没有意义（改一次标题就能让 20 条链接失效），
 * 「这次修好了没有复发」才是可执行的信息。快照只存 target 列表，单份几十 KB。
 */

// ---------- 断链历史快照 ----------

export function historyDir(): string {
  return path.join(path.dirname(brokenReportPath()), 'history')
}

interface Snapshot {
  scannedAt: string
  total: number
  targets: string[]
}

const HISTORY_KEEP = 60

/** 把一次巡检结果归档进历史（保留最近 60 份，旧的自动删） */
export async function archiveBrokenSnapshot(report: BrokenReport): Promise<string> {
  const dir = historyDir()
  await fs.mkdir(dir, { recursive: true })
  // 报告可能来自只读的空档（scannedAt 为 null 时说明还没扫过），用当前时间兜底
  const at = report.scannedAt ?? new Date().toISOString()
  // 文件名用 ISO 时间戳（去掉毫秒与冒号，Windows 也安全），排序即时间序
  const stamp = at.replace(/[:.]/g, '-')
  const file = path.join(dir, `${stamp}.json`)
  const snapshot: Snapshot = {
    scannedAt: at,
    total: report.total,
    targets: report.items.map(i => i.target).sort()
  }
  await fs.writeFile(`${file}.tmp`, JSON.stringify(snapshot, null, 2), 'utf8')
  await fs.rename(`${file}.tmp`, file)

  // 清理：只保留最近 HISTORY_KEEP 份
  const files = (await fs.readdir(dir).catch(() => [] as string[]))
    .filter(f => f.endsWith('.json'))
    .sort()
  if (files.length > HISTORY_KEEP) {
    for (const f of files.slice(0, files.length - HISTORY_KEEP)) {
      await fs.unlink(path.join(dir, f)).catch(() => {})
    }
  }
  return file
}

export async function readSnapshots(limit = HISTORY_KEEP): Promise<Snapshot[]> {
  const dir = historyDir()
  const files = (await fs.readdir(dir).catch(() => [] as string[]))
    .filter(f => f.endsWith('.json'))
    .sort()
    .slice(-Math.min(Math.max(1, limit), HISTORY_KEEP))
  const out: Snapshot[] = []
  for (const f of files) {
    try {
      const raw = await fs.readFile(path.join(dir, f), 'utf8')
      const parsed = JSON.parse(raw) as Snapshot
      if (parsed && Array.isArray(parsed.targets)) out.push(parsed)
    } catch {
      // 单份损坏不影响整体趋势判断
    }
  }
  return out
}

export interface BrokenTrend {
  /** 上一次巡检时间（没有历史为 null） */
  previousAt: string | null
  /** 本次新增的断链（上次没有、这次有） */
  added: string[]
  /** 已修复（上次有、这次没有） */
  fixed: string[]
  /** 复发（这次有、上次没有，但更早出现过） */
  recurring: string[]
  /** 历史份数 */
  snapshots: number
}

/** 用「上一次快照」对比当前报告算趋势 */
export async function computeTrend(current: BrokenReport): Promise<BrokenTrend> {
  const snaps = await readSnapshots()
  // 当前报告本身可能已被归档（broken.post.ts 先归档再算），这里剔除同一时间戳的
  const previous = [...snaps].reverse().find(s => s.scannedAt !== current.scannedAt) ?? null
  const earlier = previous ? snaps.filter(s => s.scannedAt < previous.scannedAt) : []
  const cur = new Set(current.items.map(i => i.target))
  const prev = new Set(previous?.targets ?? [])
  const everBefore = new Set<string>()
  for (const s of earlier) for (const t of s.targets) everBefore.add(t)

  const added = [...cur].filter(t => !prev.has(t)).sort()
  const fixed = [...prev].filter(t => !cur.has(t)).sort()
  const recurring = added.filter(t => everBefore.has(t))
  return {
    previousAt: previous?.scannedAt ?? null,
    added,
    fixed,
    recurring,
    snapshots: snaps.length
  }
}

// ---------- 图谱健康：孤儿 / 死胡同 / 枢纽 ----------

export interface GraphHealth {
  /** 无入链（没人引用）—— 通常是没被索引进 MOC 的新笔记 */
  orphans: Array<{ slug: string; title: string; domain: string | null; updatedAt: Date }>
  /** 无出链（不引用任何东西）—— 孤岛内容 */
  deadEnds: Array<{ slug: string; title: string; domain: string | null; updatedAt: Date }>
  /** 入链过载的枢纽（MOC 太胖，或应该拆） */
  hubs: Array<{ slug: string; title: string; incoming: number }>
  counts: { notes: number; orphans: number; deadEnds: number; hubs: number }
}

const HUB_MIN_INCOMING = 30

export async function graphHealth(opts: { limit?: number; hubMin?: number } = {}): Promise<GraphHealth> {
  const limit = Math.min(Math.max(1, opts.limit ?? 100), 1000)
  const hubMin = opts.hubMin && opts.hubMin > 0 ? opts.hubMin : HUB_MIN_INCOMING

  const notes = await prisma.note.findMany({
    where: { isPublished: true },
    select: { id: true, slug: true, title: true, domainLevel1: true, updatedAt: true }
  })
  const byId = new Map(notes.map(n => [n.id, n]))

  const incoming = await prisma.noteLink.groupBy({ by: ['targetId'], _count: { _all: true } })
  const outgoing = await prisma.noteLink.groupBy({ by: ['sourceId'], _count: { _all: true } })
  const inCount = new Map(incoming.map(r => [r.targetId, r._count._all]))
  const outCount = new Map(outgoing.map(r => [r.sourceId, r._count._all]))

  const orphans: GraphHealth['orphans'] = []
  const deadEnds: GraphHealth['deadEnds'] = []
  for (const n of notes) {
    if ((inCount.get(n.id) ?? 0) === 0) {
      orphans.push({ slug: n.slug, title: n.title, domain: n.domainLevel1, updatedAt: n.updatedAt })
    }
    if ((outCount.get(n.id) ?? 0) === 0) {
      deadEnds.push({ slug: n.slug, title: n.title, domain: n.domainLevel1, updatedAt: n.updatedAt })
    }
  }

  const hubs = incoming
    .filter(r => r._count._all >= hubMin && byId.has(r.targetId))
    .map(r => ({
      slug: byId.get(r.targetId)!.slug,
      title: byId.get(r.targetId)!.title,
      incoming: r._count._all
    }))
    .sort((a, b) => b.incoming - a.incoming)

  // 孤儿按「最近更新」倒序：刚写的新笔记最可能是漏挂索引的那些
  orphans.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  deadEnds.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())

  return {
    orphans: orphans.slice(0, limit),
    deadEnds: deadEnds.slice(0, limit),
    hubs: hubs.slice(0, limit),
    counts: { notes: notes.length, orphans: orphans.length, deadEnds: deadEnds.length, hubs: hubs.length }
  }
}

// ---------- 陈旧笔记 ----------

export interface StaleNote {
  slug: string
  title: string
  domain: string | null
  updatedAt: Date
  reviewedAt: Date | null
}

/**
 * 陈旧笔记：超过 days 天没被人工复核过（reviewedAt 为空视为从未复核）。
 * 排序用「最后活动时间」（max(updatedAt, reviewedAt)）升序，最久没动的排前面。
 */
export async function staleNotes(opts: { days?: number; limit?: number } = {}): Promise<{
  days: number
  items: StaleNote[]
  total: number
}> {
  const days = Math.min(Math.max(1, opts.days ?? 180), 3650)
  const limit = Math.min(Math.max(1, opts.limit ?? 100), 1000)
  const before = new Date(Date.now() - days * 86400_000)

  const where = {
    isPublished: true,
    OR: [{ reviewedAt: null }, { reviewedAt: { lt: before } }]
  }
  const [rows, total] = await Promise.all([
    prisma.note.findMany({
      where,
      select: { slug: true, title: true, domainLevel1: true, updatedAt: true, reviewedAt: true },
      orderBy: { updatedAt: 'asc' },
      take: limit
    }),
    prisma.note.count({ where })
  ])
  return {
    days,
    total,
    items: rows.map(r => ({
      slug: r.slug,
      title: r.title,
      domain: r.domainLevel1,
      updatedAt: r.updatedAt,
      reviewedAt: r.reviewedAt
    }))
  }
}

// ---------- 知识缺口（被反复引用但不存在的主题） ----------

export interface KnowledgeGap {
  /** 归并键：缺口主题的规范写法（取引用最多的那个 target） */
  topic: string
  /** 该簇的全部写法（大小写/空格/复数变体） */
  variants: string[]
  /** 被引用总次数 */
  references: number
  /** 引用方笔记（最多 5 个，够定位） */
  referrers: Array<{ slug: string; title: string }>
}

function gapKey(target: string): string {
  const base = target.split('/').pop() || target
  return base
    .toLowerCase()
    .replace(/\.md$/, '')
    .replace(/[\s_-]+/g, '')
    .replace(/(es|s)$/u, '')
}

/** 从断链报告里归并出「该补哪些笔记」的清单 */
export async function knowledgeGaps(limit = 30): Promise<KnowledgeGap[]> {
  const { report } = await readBrokenReport()
  if (!report) return []
  const clusters = new Map<string, KnowledgeGap>()
  for (const item of report.items) {
    const key = gapKey(item.target)
    if (!key) continue
    const cur = clusters.get(key) ?? { topic: item.target, variants: [], references: 0, referrers: [] }
    cur.references += item.count
    if (!cur.variants.includes(item.target)) cur.variants.push(item.target)
    // 主题名取「最短且引用最多」的那个写法：通常就是最规范的那个
    if (item.count > 0 && (item.target.length < cur.topic.length || cur.references === item.count)) {
      if (!cur.variants.includes(cur.topic)) cur.variants.push(cur.topic)
      cur.topic = item.target
    }
    for (const s of item.sources) {
      if (cur.referrers.length < 5 && !cur.referrers.some(r => r.slug === s.slug)) {
        cur.referrers.push({ slug: s.slug, title: s.title })
      }
    }
    clusters.set(key, cur)
  }
  return [...clusters.values()]
    .sort((a, b) => b.references - a.references || a.topic.localeCompare(b.topic))
    .slice(0, Math.min(Math.max(1, limit), 500))
}

// ---------- 总览 ----------

export interface HealthSummary {
  generatedAt: string
  broken: { total: number; scannedAt: string | null; trend: BrokenTrend | null }
  graph: { notes: number; orphans: number; deadEnds: number; hubs: number }
  suggestions: { pending: number }
  tags: { aliases: number }
  embeddings: { model: string | null; covered: number; notes: number; ratio: number }
  stale: { days: number; total: number }
}

export async function healthSummary(opts: { staleDays?: number } = {}): Promise<HealthSummary> {
  const { report } = await readBrokenReport()
  const [graph, pending, aliases, notes, embeds, stale] = await Promise.all([
    graphHealth({ limit: 1 }),
    prisma.suggestion.count({ where: { status: 'pending' } }),
    prisma.tagAlias.count(),
    prisma.note.count({ where: { isPublished: true } }),
    prisma.noteEmbedding.groupBy({ by: ['model'], _count: { _all: true } }),
    staleNotes({ days: opts.staleDays ?? 180, limit: 1 })
  ])
  const embTotal = embeds.reduce((s, e) => s + e._count._all, 0)
  return {
    generatedAt: new Date().toISOString(),
    broken: {
      total: report?.total ?? 0,
      scannedAt: report?.scannedAt ?? null,
      trend: report ? await computeTrend(report) : null
    },
    graph: graph.counts,
    suggestions: { pending },
    tags: { aliases },
    embeddings: {
      model: embeds[0]?.model ?? null,
      covered: embTotal,
      notes,
      ratio: notes ? Math.round((embTotal / notes) * 1000) / 1000 : 0
    },
    stale: { days: stale.days, total: stale.total }
  }
}
