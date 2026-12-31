import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderMarkdownPreview } from '~/utils/markdownPreview'

const ROOT = resolve(import.meta.dirname, '../..')

describe('Phase 4: 预览安全、性能红线与无障碍结构断言', () => {
  it('renderMarkdownPreview 剥离 frontmatter、转义脚本并正确渲染双链与代码块', () => {
    const md = [
      '---',
      'title: Test',
      '---',
      '## 章节',
      '参考 [[Redis 缓存|Redis]] 与 <script>alert(1)</script>',
      '```ts',
      'const a = 1 < 2',
      '```',
    ].join('\n')
    const html = renderMarkdownPreview(md)
    expect(html).not.toContain('title: Test')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('<h2>章节</h2>')
    expect(html).toContain('<span class="wiki-link">Redis</span>')
    expect(html).toContain('const a = 1 &lt; 2')
  })

  it('首屏性能红线：nuxt.config.ts 无阻塞 Google Fonts 与全局 KaTeX', () => {
    const cfg = readFileSync(resolve(ROOT, 'nuxt.config.ts'), 'utf8')
    expect(cfg).not.toContain('fonts.googleapis.com')
    expect(cfg).not.toContain('katex/dist/katex.min.css')
  })

  it('单壳与无障碍红线：无 KeepAlive 四壳、侧栏带 inert、无静态 dlg-title、NoteRow 不再外包 NuxtLink', () => {
    const layout = readFileSync(resolve(ROOT, 'app/layouts/default.vue'), 'utf8')
    expect(layout).not.toContain('<KeepAlive>')
    expect(layout).toContain('<ShellAppShell>')
    expect(layout).toContain('<CommandCenter')

    const shell = readFileSync(resolve(ROOT, 'app/components/shell/AppShell.vue'), 'utf8')
    expect(shell).toContain('<ShellWorkbenchListPane')

    const sidebar = readFileSync(resolve(ROOT, 'app/components/shell/ShellSidebar.vue'), 'utf8')
    expect(sidebar).toContain(':inert="!open"')

    const dialog = readFileSync(resolve(ROOT, 'app/components/AppDialog.vue'), 'utf8')
    expect(dialog).not.toContain('id="dlg-title"')
    expect(dialog).toContain('useFocusTrap')

    const confirmHost = readFileSync(resolve(ROOT, 'app/components/ConfirmHost.vue'), 'utf8')
    expect(confirmHost).toContain('z-[1300]')

    const noteRow = readFileSync(resolve(ROOT, 'app/components/NoteRow.vue'), 'utf8')
    expect(noteRow).toMatch(/<article\b/)
    expect(noteRow).not.toMatch(/<template>\s*<NuxtLink\b/)
  })
})
