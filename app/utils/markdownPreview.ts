/**
 * 轻量客户端安全 Markdown 预览渲染器（用于编辑分屏实时预览，避免每次敲字往返服务端）。
 * 所有原始文本先做 HTML 转义，杜绝预览态 XSS。
 */
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const renderInline = (line: string): string => {
  let out = esc(line)
  // 行内代码先占位保护
  const codes: string[] = []
  out = out.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codes.push(`<code>${code}</code>`) - 1
    return `\u0000CODE${idx}\u0000`
  })
  // 双链 [[target|alias]] 或 [[target]]
  out = out.replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_, target, alias) => {
    const label = alias || target
    return `<span class="wiki-link">${label}</span>`
  })
  // 普通链接
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
  // 粗体 / 斜体 / 删除线
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  // 还原行内代码
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codes[Number(i)] || '')
  return out
}

export function renderMarkdownPreview(raw: string): string {
  // 去掉开头 frontmatter，避免预览满屏 YAML
  const stripped = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  const lines = stripped.split(/\r?\n/)
  const out: string[] = []
  let inCode = false
  let codeLang = ''
  let codeBuf: string[] = []
  let inUl = false
  let inOl = false

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false }
    if (inOl) { out.push('</ol>'); inOl = false }
  }

  for (const line of lines) {
    if (line.startsWith('```')) {
      closeLists()
      if (!inCode) {
        inCode = true
        codeLang = esc(line.slice(3).trim())
        codeBuf = []
      } else {
        out.push(`<pre class="rounded-ctl border border-line bg-surface-2 p-3 overflow-x-auto"><code class="language-${codeLang}">${esc(codeBuf.join('\n'))}</code></pre>`)
        inCode = false
        codeLang = ''
        codeBuf = []
      }
      continue
    }
    if (inCode) {
      codeBuf.push(line)
      continue
    }
    if (!line.trim()) {
      closeLists()
      continue
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/)
    if (h) {
      closeLists()
      const lvl = h[1]!.length
      out.push(`<h${lvl}>${renderInline(h[2]!)}</h${lvl}>`)
      continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      closeLists()
      out.push('<hr />')
      continue
    }
    if (line.startsWith('> ')) {
      closeLists()
      out.push(`<blockquote><p>${renderInline(line.slice(2))}</p></blockquote>`)
      continue
    }
    const ul = line.match(/^\s*[-*+]\s+(.*)$/)
    if (ul) {
      if (inOl) { out.push('</ol>'); inOl = false }
      if (!inUl) { out.push('<ul>'); inUl = true }
      out.push(`<li>${renderInline(ul[1]!)}</li>`)
      continue
    }
    const ol = line.match(/^\s*\d+\.\s+(.*)$/)
    if (ol) {
      if (inUl) { out.push('</ul>'); inUl = false }
      if (!inOl) { out.push('<ol>'); inOl = true }
      out.push(`<li>${renderInline(ol[1]!)}</li>`)
      continue
    }
    closeLists()
    out.push(`<p>${renderInline(line)}</p>`)
  }
  if (inCode) {
    out.push(`<pre class="rounded-ctl border border-line bg-surface-2 p-3 overflow-x-auto"><code>${esc(codeBuf.join('\n'))}</code></pre>`)
  }
  closeLists()
  return out.join('\n')
}
