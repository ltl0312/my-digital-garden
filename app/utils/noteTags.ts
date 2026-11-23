/**
 * 标签归一化：后端既可能返回字符串数组，也可能返回 `{ tag: { name } }` 关系对象数组。
 * 视觉层只允许拿到干净的标签名，严禁把对象形态直接怼进模板（会渲染成 JSON 噪声）。
 */
export interface TagLike {
  name?: string | null
  tag?: { name?: string | null } | null
}

export function noteTagNames(input: unknown, limit = 8): string[] {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  for (const raw of input as Array<TagLike | string>) {
    const name = typeof raw === 'string' ? raw : (raw?.tag?.name ?? raw?.name)
    const clean = typeof name === 'string' ? name.trim() : ''
    if (clean && !out.includes(clean)) out.push(clean)
  }
  return out.slice(0, limit)
}
