export type LayoutMode = 'browse' | 'reading' | 'workbench'
export type LegacyAppStyle = 'classic' | 'v2-minimal' | 'v2-editorial' | 'v2-workbench'

export interface LayoutModeMeta {
  mode: LayoutMode
  legacyStyle: Exclude<LegacyAppStyle, 'v2-editorial'>
  label: string
  hint: string
}

export const LAYOUT_MODE_META: readonly LayoutModeMeta[] = [
  { mode: 'browse', legacyStyle: 'classic', label: '经典双栏', hint: '左侧目录树 + 主区浏览' },
  { mode: 'reading', legacyStyle: 'v2-minimal', label: '极简阅读', hint: '默认收起侧栏，聚焦单列正文' },
  { mode: 'workbench', legacyStyle: 'v2-workbench', label: '三栏工作台', hint: '目录 / 列表 / 正文并排连续阅览' },
] as const

export interface ResolvedLayoutState {
  mode: LayoutMode
  immersive: boolean
}

/**
 * 将历史存储值（classic / v2-minimal / v2-editorial / v2-workbench）或新枚举无损映射至统一布局态。
 * 非法/脏值一律回落到 browse + 非沉浸，不抛错。
 */
export function resolveLayoutFromStored(
  raw: unknown,
  fallbackBase: LayoutMode = 'browse'
): ResolvedLayoutState {
  switch (raw) {
    case 'classic':
    case 'browse':
      return { mode: 'browse', immersive: false }
    case 'v2-minimal':
    case 'reading':
      return { mode: 'reading', immersive: false }
    case 'v2-workbench':
    case 'workbench':
      return { mode: 'workbench', immersive: false }
    case 'v2-editorial':
      return { mode: fallbackBase, immersive: true }
    default:
      return { mode: 'browse', immersive: false }
  }
}

export function toLegacyAppStyle(mode: LayoutMode, immersive: boolean): LegacyAppStyle {
  if (immersive) return 'v2-editorial'
  if (mode === 'reading') return 'v2-minimal'
  if (mode === 'workbench') return 'v2-workbench'
  return 'classic'
}
