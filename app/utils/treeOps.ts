export interface SimpleTreeNode {
  name: string
  type: 'dir' | 'file'
  children?: SimpleTreeNode[]
}

/**
 * 查找目标路径（文件或目录）的**同级**节点列表。
 * 根目录节点返回顶层 nodes；子目录内节点返回其父目录的 children。
 */
export function findSiblings<T extends SimpleTreeNode>(nodes: T[], targetPath: string): T[] {
  const clean = targetPath.replace(/^\/+|\/+$/g, '')
  if (!clean) return []
  const cut = clean.lastIndexOf('/')
  if (cut < 0) return nodes
  const parentPath = clean.slice(0, cut)
  const walk = (list: T[], base: string): T[] => {
    for (const n of list) {
      if (n.type !== 'dir') continue
      const p = base ? `${base}/${n.name}` : n.name
      if (p === parentPath) return (n.children || []) as T[]
      if (parentPath.startsWith(`${p}/`)) {
        return walk((n.children || []) as T[], p)
      }
    }
    return []
  }
  return walk(nodes, '')
}

/**
 * 重命名完成后计算当前打开笔记的新 slug。
 * - 文件改名：直接返回 `newPath`
 * - 目录改名：把 `currentSlug` 的旧目录前缀替换为 `newPath`（保留目录内相对子路径）
 */
export function resolveRenamedNoteSlug(opts: {
  newPath: string
  oldPath: string
  isDir: boolean
  currentSlug: string
}): string {
  const cleanNew = opts.newPath.replace(/^\/+|\/+$/g, '')
  if (!cleanNew) return ''
  if (!opts.isDir) return cleanNew
  const cleanOld = opts.oldPath.replace(/^\/+|\/+$/g, '')
  const cur = opts.currentSlug.replace(/^\/+|\/+$/g, '')
  if (!cur) return ''
  if (cleanOld && cur.startsWith(`${cleanOld}/`)) {
    return `${cleanNew}${cur.slice(cleanOld.length)}`
  }
  const leaf = cur.slice(cur.lastIndexOf('/') + 1)
  return leaf ? `${cleanNew}/${leaf}` : ''
}
