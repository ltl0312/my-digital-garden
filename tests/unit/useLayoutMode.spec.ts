import { describe, it, expect } from 'vitest'
import { resolveLayoutFromStored, toLegacyAppStyle } from '~/utils/layoutMode'

describe('Task 5: 旧偏好向单一主壳布局态无损映射', () => {
  it('四套旧风格枚举全部正确映射', () => {
    expect(resolveLayoutFromStored('classic')).toEqual({ mode: 'browse', immersive: false })
    expect(resolveLayoutFromStored('v2-minimal')).toEqual({ mode: 'reading', immersive: false })
    expect(resolveLayoutFromStored('v2-workbench')).toEqual({ mode: 'workbench', immersive: false })
    expect(resolveLayoutFromStored('v2-editorial', 'workbench')).toEqual({ mode: 'workbench', immersive: true })
  })

  it('非法或脏值安全回落到默认双栏非沉浸态', () => {
    expect(resolveLayoutFromStored(null)).toEqual({ mode: 'browse', immersive: false })
    expect(resolveLayoutFromStored('')).toEqual({ mode: 'browse', immersive: false })
    expect(resolveLayoutFromStored('unknown-v99')).toEqual({ mode: 'browse', immersive: false })
  })

  it('双向往返编码与旧 Cookie/localStorage 契约一致', () => {
    expect(toLegacyAppStyle('browse', false)).toBe('classic')
    expect(toLegacyAppStyle('reading', false)).toBe('v2-minimal')
    expect(toLegacyAppStyle('workbench', false)).toBe('v2-workbench')
    expect(toLegacyAppStyle('workbench', true)).toBe('v2-editorial')
  })
})
