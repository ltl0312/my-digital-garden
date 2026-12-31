import { describe, it, expect } from 'vitest'
import { findSiblings, resolveRenamedNoteSlug } from '~/utils/treeOps'
import { scoreSearchEntry } from '~/utils/searchScore'
import { isSaveSynced, mergeSavedNote } from '~/utils/editorSync'

describe('Task 3: 编辑器保存同步判定与 HTML 合并', () => {
  it('缺少 htmlContent 或 indexed=false 时必须判定为未同步（queued）', () => {
    expect(isSaveSynced({ ok: true, version: 'v2', indexed: false })).toBe(false)
    expect(isSaveSynced({ ok: true, version: 'v2', updatedAt: '2026-01-01T00:00:00Z' })).toBe(false)
    expect(isSaveSynced({ ok: true, version: 'v2', indexed: true, htmlContent: '<p>new</p>' })).toBe(true)
  })

  it('mergeSavedNote 将服务端返回的新 htmlContent / title / summary 立即合入', () => {
    const prev = { slug: 'a/b', title: 'Old', content: 'old', htmlContent: '<p>old</p>', version: 'v1' }
    const next = mergeSavedNote(
      prev,
      '# New\nbody',
      { version: 'v2', indexed: true, title: 'New', htmlContent: '<h1>New</h1><p>body</p>', updatedAt: '2026-12-31T02:00:00Z' },
      '2026-12-31T00:00:00Z'
    )
    expect(next.htmlContent).toBe('<h1>New</h1><p>body</p>')
    expect(next.title).toBe('New')
    expect(next.version).toBe('v2')
    expect(next.content).toBe('# New\nbody')
  })
})

describe('Task 4: 树同级查找、目录改名路径与搜索打分', () => {
  const tree = [
    {
      name: 'ltl',
      type: 'dir' as const,
      children: [
        {
          name: 'db',
          type: 'dir' as const,
          children: [
            { name: 'redis', type: 'file' as const },
            { name: 'mysql', type: 'file' as const },
          ],
        },
        { name: 'readme', type: 'file' as const },
      ],
    },
    { name: 'root-note', type: 'file' as const },
  ]

  it('findSiblings 对文件与目录均返回同级节点，不误返回子节点', () => {
    expect(findSiblings(tree, 'ltl/db/redis').map((n) => n.name)).toEqual(['redis', 'mysql'])
    expect(findSiblings(tree, 'ltl/db').map((n) => n.name)).toEqual(['db', 'readme'])
    expect(findSiblings(tree, 'root-note').map((n) => n.name)).toEqual(['ltl', 'root-note'])
  })

  it('目录改名后保留深层子路径，不重复拼接旧目录名', () => {
    expect(
      resolveRenamedNoteSlug({
        oldPath: 'ltl/db',
        newPath: 'ltl/database',
        isDir: true,
        currentSlug: 'ltl/db/sub/redis',
      })
    ).toBe('ltl/database/sub/redis')
    expect(
      resolveRenamedNoteSlug({
        oldPath: 'ltl/db/redis',
        newPath: 'ltl/db/redis-cluster',
        isDir: false,
        currentSlug: 'ltl/db/redis',
      })
    ).toBe('ltl/db/redis-cluster')
  })

  it('scoreSearchEntry 在仅命中路径时返回 titleMatch=-1 且不越界', () => {
    const entry = {
      slug: 'ltl/database/caching',
      title: '缓存实战',
      dir: 'ltl/database',
      lowTitle: '缓存实战',
      lowSlug: 'ltl/database/caching',
      depth: 2,
    }
    const pathHit = scoreSearchEntry(entry, 'database')
    expect(pathHit).not.toBeNull()
    expect(pathHit!.titleMatch).toBe(-1)
    expect(pathHit!.score).toBe(42)

    const titleHit = scoreSearchEntry(entry, '实战')
    expect(titleHit).not.toBeNull()
    expect(titleHit!.titleMatch).toBe(2)
    expect(titleHit!.score).toBeGreaterThan(pathHit!.score)
  })
})
