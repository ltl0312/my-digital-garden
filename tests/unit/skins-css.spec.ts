import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindConfig from '../../tailwind.config.js'

const ROOT = resolve(__dirname, '../..')

describe('Task 1: Tailwind 语义令牌与 skins.css 语法完整性', () => {
  it('tailwind.config.js 必须注册 accent-text 与 accent-soft 颜色令牌', () => {
    const colors = (tailwindConfig as any).theme?.extend?.colors ?? {}
    expect(colors['accent-text']).toBe('var(--accent-text)')
    expect(colors['accent-soft']).toBe('var(--accent-soft)')
  })

  it('skins.css 不得生成含 none 的多段逗号 box-shadow 组合', () => {
    const css = readFileSync(resolve(ROOT, 'app/assets/css/skins.css'), 'utf8')
    // 禁止运行时拼出 `box-shadow: var(--card-inner), var(--card-shadow)`（任一为 none 时整条声明被丢弃）
    expect(css).not.toMatch(/box-shadow:\s*var\(--card-inner\),\s*var\(--card-shadow\)/)
    expect(css).not.toMatch(/box-shadow:\s*var\(--card-inner\),\s*var\(--shadow-2\)/)
    // 任何合成的 --card-box-shadow / --card-hover-shadow 不得在逗号两侧出现 none
    expect(css).not.toMatch(/--card-(?:box|hover)-shadow:\s*[^;]*\bnone\s*,/)
    expect(css).not.toMatch(/--card-(?:box|hover)-shadow:\s*[^;]*,\s*none\b/)
  })

  it('skins.css 暗色变体中 --growing-ink 必须基于 --growing 而非错取 --evergreen', () => {
    const css = readFileSync(resolve(ROOT, 'app/assets/css/skins.css'), 'utf8')
    const darkBlocks = css.match(/html\.dark\[data-skin="[^"]+"\]\s*\{[\s\S]*?\}/g) ?? []
    expect(darkBlocks.length).toBeGreaterThanOrEqual(8)
    for (const blk of darkBlocks) {
      const evergreen = blk.match(/--evergreen:\s*([^;]+);/)?.[1]?.trim()
      const growingInk = blk.match(/--growing-ink:\s*([^;]+);/)?.[1]?.trim()
      expect(evergreen).toBeTruthy()
      expect(growingInk).toBeTruthy()
      expect(growingInk).not.toBe(evergreen)
    }
  })

  it('全站 Vue 组件不得再对 CSS 变量色使用 Tailwind /NN 透明度边框类', () => {
    const targets = [
      'app/components/StatusBadge.vue',
      'app/components/RoleBadge.vue',
      'app/components/ToastHost.vue',
      'app/components/AuditPanel.vue',
      'app/components/SuggestionPickerDialog.vue',
      'app/pages/admin.vue',
    ]
    for (const rel of targets) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8')
      expect(src, `${rel} 仍含失效的 var() /NN 边框类`).not.toMatch(
        /border-(?:evergreen|growing|seedling|accent|danger)\/\d+/
      )
    }
  })

  it('首页与分类页不得把 hex 颜色变量传给 hsl(var(--h) ...)', () => {
    for (const rel of ['app/pages/index.vue', 'app/pages/browse.vue']) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8')
      expect(src, `${rel} 仍把 --seedling/--growing/--evergreen 传给 --h`).not.toMatch(
        /maturityHue[\s\S]{0,120}--seedling/
      )
    }
  })
})
