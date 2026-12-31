export interface SearchIndexEntry {
  slug: string
  title: string
  dir: string
  lowTitle: string
  lowSlug: string
  depth: number
}

export interface SearchScoreResult {
  score: number
  /** 标题内命中下标（0-based），仅命中路径时为 -1 */
  titleMatch: number
}

/**
 * 将标题与路径匹配拆分计算：
 * - 标题前缀命中（100）> 标题子串命中（60–80）> 路径子串命中（40，titleMatch = -1）
 * 避免原先把 title + slug 拼在一起导致 lowSlug 永远不可达且 titleMatch 越界。
 */
export function scoreSearchEntry(entry: SearchIndexEntry, needleLower: string): SearchScoreResult | null {
  if (!needleLower) return null
  const atTitle = entry.lowTitle.indexOf(needleLower)
  if (atTitle === 0) {
    return { score: 100 + Math.min(entry.depth, 5), titleMatch: 0 }
  }
  if (atTitle > 0) {
    return { score: 80 - Math.min(atTitle, 20) + Math.min(entry.depth, 5), titleMatch: atTitle }
  }
  if (entry.lowSlug.includes(needleLower)) {
    return { score: 40 + Math.min(entry.depth, 5), titleMatch: -1 }
  }
  return null
}
