// 「我现在在看哪个分类」的唯一真相
//
// 为什么需要它：分类在四个骨架里有四个各说各话的判据 —— 侧栏只认 `route.query.dir`、
// 首页卡跳 `/browse?kind=&value=`、标签走 `/notes?tag=`、行内 chip 又是 `meta.domain`。
// 结果就是同一个「ltl/03-数据库」在侧栏没有高亮、在 editorial 的 kicker 里显示成「全部笔记」，
// 而右侧列表其实早就按它筛过了。这里把两种 URL 形态收敛成一个可比较的 facet 对象。
//
// URL 契约（四种骨架共用）：
//   · 目录/类型/成熟度/领域 → `/browse?kind=dir|type|maturity|domain&value=<值>`
//   · 标签 → `/notes?tag=<标签名>`（标签是正交叠加条件，能和其他轴同时成立）
//   · 清空 → `/notes`
import { MATURITY_LABEL } from '#shared/note-types'

export type FacetAxis = 'dir' | 'type' | 'maturity' | 'domain' | 'tag'

export const FACET_AXIS_LABEL: Record<FacetAxis, string> = {
  dir: '目录',
  type: '类型',
  maturity: '成熟度',
  domain: '领域',
  tag: '标签'
}

/** 能落到 `/browse?kind=` 上的轴 */
export const BROWSE_KINDS = ['dir', 'type', 'maturity', 'domain'] as const

export interface ActiveFacet {
  /** '' = 没有分类（就是「全部笔记」） */
  axis: FacetAxis | ''
  value: string
  /** 给人看的标题：目录取叶子名，类型/领域取原名，成熟度取中文名 */
  label: string
}

const one = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? String(v[0] ?? '') : '')

/** 目录值 → 叶子目录名（`ltl/03-数据库/MongoDB` → `MongoDB`） */
export const leafOf = (path: string): string => {
  const parts = (path || '').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export function labelOfFacet(axis: FacetAxis, value: string): string {
  if (axis === 'maturity') return MATURITY_LABEL[value.toUpperCase()] ?? value
  if (axis === 'dir') return leafOf(value)
  return value
}

/** 任一轴 + 值 → 该分类的地址（侧栏、首页卡、chip、索引页都从这里取，不可能拼错） */
export function facetHref(axis: FacetAxis, value: string) {
  if (axis === 'tag') return { path: '/notes', query: { tag: value } }
  return { path: '/browse', query: { kind: axis, value: axis === 'maturity' ? value.toUpperCase() : value } }
}

export function useActiveFacet() {
  const route = useRoute()

  const facet = computed<ActiveFacet>(() => {
    const kindRaw = one(route.query.kind)
    const kind = (BROWSE_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as FacetAxis) : ''
    if (kind) {
      const value = one(route.query.value)
      return value ? { axis: kind, value, label: labelOfFacet(kind, value) } : { axis: '', value: '', label: '' }
    }
    // 列表页形态：只认一个轴（后端的组合筛选仍可用 URL 手写，但界面上一次只展示一个分类）
    for (const axis of ['dir', 'type', 'maturity', 'domain', 'tag'] as FacetAxis[]) {
      const value = one(route.query[axis])
      if (value) return { axis, value: axis === 'maturity' ? value.toUpperCase() : value, label: labelOfFacet(axis, axis === 'maturity' ? value.toUpperCase() : value) }
    }
    return { axis: '', value: '', label: '' }
  })

  /** 侧栏「目录」面板的高亮值（不是目录轴时为空 → 侧栏不高亮任何一行） */
  const activeDir = computed(() => (facet.value.axis === 'dir' ? facet.value.value : ''))
  const activeTag = computed(() => (facet.value.axis === 'tag' ? facet.value.value : ''))

  const isActive = (axis: FacetAxis, value: string): boolean =>
    facet.value.axis === axis
    && (axis === 'maturity' ? facet.value.value.toUpperCase() === value.toUpperCase() : facet.value.value === value)

  /** 当前分类的标题；没有分类时给调用方的兜底文案 */
  const title = (fallback = '全部笔记'): string => facet.value.label || fallback

  const clearHref = computed(() => ({ path: '/notes' }))

  return { facet, activeDir, activeTag, isActive, title, clearHref }
}
