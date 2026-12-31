import { prisma } from './db'
import { normalizeLinkTarget, readBrokenReport, resolveLinkTargets } from './broken-links'

/**
 * 断链的规则式批量修复 —— 只处理「机械可判定」的那一类。
 *
 * 断链里真正的噪声不是「写错了笔记名」，而是：
 *   · 从别的系统搬来的链接带 `.md` 后缀（`[[Kafka.md]]`）
 *   · 全角括号/全角斜杠（`[[数据库／MySQL]]`）
 *   · 多余空格与大小写（`[[ kafka ]]`、`[[kubernetes]]` vs `[[Kubernetes]]`）
 *   · 用了标题而不是文件名（`[[Kafka 深度剖析]]` → `数据库/Kafka-深度剖析`）
 * 这些都能靠「归一化后唯一命中」判死，不该让人一条条点。
 *
 * 判定只出**唯一解**：同一归一化键命中两篇以上就标 ambiguous 交回人工。
 * 这条约束是刻意的 —— 批量自动改错链接比留一条断链更糟（错链不会被巡检发现）。
 */

export type AutofixRule = 'strip-ext' | 'normalize-sep' | 'case-fold' | 'title-match' | 'alias-fold'

export interface AutofixSuggestion {
  target: string
  /** 唯一命中时为可执行候选 */
  to: string | null
  rule: AutofixRule | null
  /** 该 target 被引用多少次（决定批量修复的收益排序） */
  references: number
  /** 归一化后命中多个候选，需人工挑 */
  ambiguous: string[]
}

/** 归一化键：全角转半角、去 .md、去空白与 / _ - 、小写 */
export function foldKey(raw: string): string {
  const half = raw
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
  return half
    .toLowerCase()
    .replace(/\.md$/i, '')
    .replace(/[\s/_\-·]+/g, '')
}

interface CorpusEntry {
  slug: string
  title: string
  base: string
  baseKey: string
  titleKey: string
  aliases: string[]
}

async function loadCorpus(): Promise<CorpusEntry[]> {
  const rows = await prisma.note.findMany({
    where: { isPublished: true },
    select: { slug: true, title: true, metadata: true }
  })
  return rows.map((r) => {
    const base = r.slug.split('/').pop() || r.slug
    const meta = (r.metadata ?? {}) as Record<string, unknown>
    const aliases = Array.isArray(meta.aliases)
      ? (meta.aliases as unknown[]).filter((a): a is string => typeof a === 'string')
      : []
    return {
      slug: r.slug,
      title: r.title,
      base,
      baseKey: foldKey(base),
      titleKey: foldKey(r.title),
      aliases
    }
  })
}

/**
 * 给出可批量执行的重写建议。
 * @param opts.targets 只处理这些（默认全部断链目标）
 */
export async function suggestAutofix(opts: { targets?: string[] } = {}): Promise<{
  suggestions: AutofixSuggestion[]
  fixable: number
  manual: number
}> {
  const { report } = await readBrokenReport()
  if (!report) return { suggestions: [], fixable: 0, manual: 0 }

  const wanted = opts.targets?.length ? new Set(opts.targets.map(t => normalizeLinkTarget(t))) : null
  const items = report.items.filter(i => !wanted || wanted.has(normalizeLinkTarget(i.target)))
  if (!items.length) return { suggestions: [], fixable: 0, manual: 0 }

  const corpus = await loadCorpus()
  const byBaseKey = new Map<string, CorpusEntry[]>()
  const byTitleKey = new Map<string, CorpusEntry[]>()
  for (const c of corpus) {
    byBaseKey.set(c.baseKey, [...(byBaseKey.get(c.baseKey) ?? []), c])
    byTitleKey.set(c.titleKey, [...(byTitleKey.get(c.titleKey) ?? []), c])
  }

  const suggestions: AutofixSuggestion[] = []
  for (const item of items) {
    const target = item.target
    const references = item.count
    const base = (target.split('/').pop() || target).trim()
    let rule: AutofixRule | null = null
    let hit: CorpusEntry[] = []

    // ① 带 .md 后缀
    if (/\.md$/i.test(base)) {
      rule = 'strip-ext'
      hit = byBaseKey.get(foldKey(base)) ?? []
      if (!hit.length) {
        // 去掉后缀仍不中，交给后续规则继续试（rule 只用于展示，不阻断）
        rule = null
      }
    }
    // ② 归一化分隔符 / 全角半角 / 大小写后唯一命中
    if (!hit.length) {
      hit = byBaseKey.get(foldKey(base)) ?? []
      if (hit.length) rule = rule ?? (base.toLowerCase() !== base ? 'case-fold' : 'normalize-sep')
    }
    // ③ 用标题当链接
    if (!hit.length) {
      hit = byTitleKey.get(foldKey(base)) ?? []
      if (hit.length) rule = 'title-match'
    }
    // ④ 命中别人的 aliases（链路解析失败时，说明别名表里有但它不是别的笔记的 slug）
    if (!hit.length) {
      const key = foldKey(base)
      hit = corpus.filter(c => c.aliases.some(a => foldKey(a) === key))
      if (hit.length) rule = 'alias-fold'
    }

    // 解析复核：候选必须真的能被现有三级解析命中，否则「修完还是断链」
    let to: string | null = null
    const candidates = [...new Set(hit.map(h => h.slug))]
    if (candidates.length === 1) {
      const resolved = await resolveLinkTargets([candidates[0]!])
      if (resolved.get(candidates[0]!)) to = candidates[0]!
    }

    suggestions.push({
      target,
      to,
      rule: to ? rule : null,
      references,
      ambiguous: candidates.length > 1 ? candidates : []
    })
  }

  suggestions.sort((a, b) => b.references - a.references || a.target.localeCompare(b.target))
  const fixable = suggestions.filter(s => s.to).length
  return { suggestions, fixable, manual: suggestions.length - fixable }
}
