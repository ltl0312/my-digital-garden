import { describe, it, expect } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import rehypeShiki from '@shikijs/rehype'
import rehypeStringify from 'rehype-stringify'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '../..')

describe('Task 2: Shiki 双主题与排版层叠', () => {
  it('server/utils/markdown.ts 使用 light/dark 双主题而非写死单一 nord', () => {
    const src = readFileSync(resolve(ROOT, 'server/utils/markdown.ts'), 'utf8')
    expect(src).toContain("light: 'github-light'")
    expect(src).toContain("dark: 'nord'")
    expect(src).toContain('defaultColor: false')
  })

  it('Shiki 双主题实际渲染输出 --shiki-light 与 --shiki-dark 变量', async () => {
    const html = String(
      await unified()
        .use(remarkParse)
        .use(remarkRehype)
        .use(rehypeShiki as any, {
          themes: { light: 'github-light', dark: 'nord' },
          defaultColor: false,
        })
        .use(rehypeStringify)
        .process('```ts\nconst x: number = 1\n```')
    )
    expect(html).toContain('--shiki-light:')
    expect(html).toContain('--shiki-dark:')
  })

  it('main.css 区分存量单主题 nord 与新版双主题 shiki-themes，确保亮色下绝不出现浅底浅字', () => {
    const css = readFileSync(resolve(ROOT, 'app/assets/css/main.css'), 'utf8')
    expect(css).toContain('.prose .katex-display')
    expect(css).toContain('.prose pre.shiki:not(.shiki-themes)')
    expect(css).toContain('.prose pre.shiki.shiki-themes')
    expect(css).toContain('var(--shiki-light')
    expect(css).toContain('var(--shiki-dark')
    const baseLayer = css.match(/@layer base\s*\{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(baseLayer).not.toContain('.font-serif')
  })
})
