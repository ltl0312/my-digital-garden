export interface SaveNoteResponse {
  ok?: boolean
  slug?: string
  updatedAt?: string
  indexed?: boolean
  synced?: boolean
  version?: string | number
  title?: string
  htmlContent?: string
  summary?: string | null
  readingTime?: number | null
}

/**
 * 判断写入响应是否已经包含最新入库且可立即渲染的 HTML：
 * - 仅当服务端显式确认 `indexed === true`（或兼容旧 `synced === true`）且带回 `htmlContent` 时才算完全同步；
 * - 否则必须走 `queued` 路径补拉一次详情，避免退出编辑态后 `<ArticleReader>` 继续渲染旧 HTML。
 */
export function isSaveSynced(res: SaveNoteResponse | null | undefined): boolean {
  if (!res) return false
  if (res.indexed === false) return false
  if (typeof res.htmlContent === 'string') {
    return res.indexed === true || res.synced === true || res.version !== undefined
  }
  return false
}

export function mergeSavedNote<T extends Record<string, any>>(
  prev: T | null,
  draft: string,
  res: SaveNoteResponse | null | undefined,
  fallbackIso: string
): T {
  const at = typeof res?.updatedAt === 'string' ? res.updatedAt : fallbackIso
  return {
    ...(prev || ({} as T)),
    content: draft,
    updatedAt: at,
    ...(res?.version !== undefined ? { version: res.version } : {}),
    ...(typeof res?.title === 'string' ? { title: res.title } : {}),
    ...(typeof res?.htmlContent === 'string' ? { htmlContent: res.htmlContent } : {}),
    ...(res?.summary !== undefined ? { summary: res.summary } : {}),
    ...(res?.readingTime !== undefined ? { readingTime: res.readingTime } : {}),
  }
}
