<script setup lang="ts">
import {
  Filter, FolderTree, Grid2x2, Tags, X, Upload, FolderPlus,
  FilePlus, Pencil, Files, ClipboardPaste, Trash2, Link2, SquareArrowOutUpRight, Sparkles
} from 'lucide-vue-next'
import type { DomainFacet, TagGroup, VaultStats } from '~/composables/useFacets'
import type { MenuItem } from './TreeContextMenu.vue'

// ContextSidebar（spec ch.4/6）：头部（Vault 名 + 计数 + 过滤）· 分段面板（结构 / 目录 / 标签）
// · 剪贴板提示条插槽 · 底部同步状态；宽度由 AppShell 持有并持久化。
interface TreeNode { name: string; type: 'dir' | 'file'; slug?: string; title?: string; maturity?: string; children?: TreeNode[] }

const props = defineProps<{
  tree: TreeNode[]
  sections: DomainFacet[]
  tagGroups: TagGroup[]
  stats: VaultStats
  totalNotes: number
  canManage: boolean
  activeTag?: string
  activeDir?: string
  currentSlug?: string
  /** 目录树正在首屏加载（树改为客户端取数后才有这一态，见 useFacets 的注释） */
  treePending?: boolean
  /** 目录树取数失败：显示可重试的提示，而不是伪装成「空 vault」 */
  treeError?: boolean
  /** 标签同样是客户端取数（见 useFacets）：首帧给骨架，别显示成「没有标签」 */
  tagsPending?: boolean
  /** 目录面板（/api/overview 的 sections）是否还在加载 / 失败了 */
  sectionsPending?: boolean
  sectionsError?: boolean
}>()

const emit = defineEmits<{
  (e: 'start-resize', ev: PointerEvent): void
  (e: 'import'): void
  /** 重新拉取目录树（首屏加载失败时的手动重试） */
  (e: 'reload-tree'): void
  /** 新建文件夹到指定父目录（空串 = vault 顶层） */
  (e: 'new-folder', parent: string): void
  /** 在指定目录下新建笔记 */
  (e: 'new-note', parent: string): void
}>()

type Panel = 'tree' | 'dir' | 'tag'
// 面板选择跨组件共享：详情页「在结构树中定位」需要把面板切回「结构」
const panel = useState<Panel>('shell-sidebar-panel', () => 'tree')

/**
 * 过滤词分成两份：`query` 是**已提交**、真正驱动过滤的值，`queryInput` 是输入框里的即时内容。
 *
 * 为什么要拆开：中文用拼音输入时，compositionstart→compositionend 之间每敲一个字母
 * 都会触发 input 事件。直接拿它过滤，输入「工程」的过程会先按 g / en / go 反复重排整棵树，
 * 命中数来回跳、滚动位置也跟着乱。这里只把 compositionend 后的结果提交给 `query`。
 */
const query = ref('')
const queryInput = ref('')
const composing = ref(false)

const onQueryInput = (e: Event) => {
  const v = (e.target as HTMLInputElement).value
  queryInput.value = v
  if (!composing.value) query.value = v
}
const onQueryCompositionStart = () => { composing.value = true }
const onQueryCompositionEnd = (e: Event) => {
  composing.value = false
  const v = (e.target as HTMLInputElement).value
  queryInput.value = v
  query.value = v
}
/** 清除按钮 / 程序化重置：两份值一起清，避免输入框空了但过滤还在生效 */
const resetQuery = () => {
  queryInput.value = ''
  query.value = ''
}

// 树是客户端取数的（见 useFacets）：服务端 pending 永远是 false、data 永远是 null，
// 若直接按 treePending 渲染，SSR 出「空树」而客户端首帧出「骨架」——两者 DOM 不同，
// Vue 会报 hydration mismatch 并退化成整树重渲染。用 mounted 把首帧钉成同一形态。
const mounted = ref(false)
onMounted(() => { mounted.value = true })
/** 目录面板失败后的手动重试：overview 是 useAsyncData 的具名键，直接刷新它 */
const reloadOverview = () => { void refreshNuxtData('overview') }

const PANELS: { key: Panel; label: string; icon: any }[] = [
  { key: 'tree', label: '结构', icon: FolderTree },
  { key: 'dir', label: '目录', icon: Grid2x2 },
  { key: 'tag', label: '标签', icon: Tags }
]

// 过滤：目录递归保留（仅当子节点有命中时），与过滤前行为一致
const filteredTree = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return props.tree
  const walk = (nodes: TreeNode[]): TreeNode[] => {
    const out: TreeNode[] = []
    for (const n of nodes) {
      if (n.type === 'dir') {
        const children = walk(n.children || [])
        if (children.length) out.push({ ...n, children })
      } else if (n.name.toLowerCase().includes(q) || (n.slug || '').toLowerCase().includes(q)) {
        out.push(n)
      }
    }
    return out
  }
  return walk(props.tree)
})

// 过滤只在**已加载的树节点**里比 name/slug，所以「有过滤词却 0 命中」有两种可能：
// 真的没有，或者那篇笔记在没展开/没加载的分支里。给一条去全库搜索的出路，
// 而不是让人对着一个空面板怀疑 vault 是不是空的。
const filterEmpty = computed(() => query.value.trim().length > 0 && filteredTree.value.length === 0)
const filterKeyword = computed(() => query.value.trim())
const searchAllNotes = () => navigateTo(`/notes?q=${encodeURIComponent(filterKeyword.value)}`)

/**
 * 底部同步状态三态。以前那颗绿点是恒亮 + animate-pulse 的纯装饰：
 * 取数失败也照样转圈，用户没有任何办法判断「侧栏里的数据到底是不是新的」。
 *
 * 判定只用父组件已经传进来的真实取数状态，不额外发请求：
 *   loading = 首帧未挂载（SSR 与客户端首帧保持同一形态，避免 hydration 错配）/ 树或标签仍在取
 *   error   = 目录树取数失败（tags 的失败没有传进来，但树失败足以说明这一轮同步没成）
 *   ok      = 两者都不再 pending，且树确实到了
 */
const syncPhase = computed<'loading' | 'error' | 'ok'>(() => {
  if (!mounted.value) return 'loading'
  if (props.treeError) return 'error'
  if (props.treePending || props.tagsPending) return 'loading'
  return props.tree.length ? 'ok' : 'loading'
})

// 完成时刻只在「进入 ok」的那一刻记一次；后续 props 抖动（重取、切页）会先回到 loading
// 再重新记时，这样显示的一直是**本轮数据到齐**的时间，而不是组件挂载时间。
const syncedAt = ref<Date | null>(null)
watch(syncPhase, (p) => {
  syncedAt.value = p === 'ok' ? new Date() : null
}, { immediate: true })

const syncText = computed(() => {
  if (syncPhase.value === 'loading') return '同步中…'
  if (syncPhase.value === 'error') return '同步失败'
  const t = syncedAt.value
  if (!t) return '已同步'
  // 固定 24h 制、两位补零，避免 09:05 在某语言环境下变成 9:05 让底栏宽度来回跳
  return `已同步 · ${t.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`
})

// ── 结构树右键菜单（spec 6 / 8.9）────────────────────────────
// 角色与结构保护规则与服务端保持一致：服务端始终是权威（前端置灰只是第一道门）
const toast = useToast()
const { confirm } = useConfirm()
// 结构树右键的「标签 · 领域自动分配」也走统一入口（分片提交 + 生成后打开审核面板并只看这几篇）
const { reviewForSlugs, collectSlugsInDir } = useSuggestionReview()
// 重命名收尾要用到：notesRev 触发列表页重取（列表页数据不是 useAsyncData 托管的）、
// editorOpen 用于判断「正在编辑」时不要跳走（草稿只在组件内存里，跳走就丢）
const route = useRoute()
const { notesRev } = useNoteActions()
const editorOpen = useState<boolean>('shell-editor-open', () => false)
const requestFetch = useRequestFetch()

/** 结构目录：vault 根 + KnowledgeBase 本身 + KnowledgeBase/NN_* 一层，任何人（含 root）禁改禁删。
 *  必须与服务端 `isStructuralPath`（server/utils/vault.ts）逐字一致 —— 此前前端写成
 *  「任意一层目录都算」（segs.length === 1）且漏了 KnowledgeBase 前缀限定，导致 vault 下
 *  普通目录（如 zrw）的重命名/删除被误禁用。 */
const isStructural = (path: string) => {
  const segs = path.split('/').filter(Boolean)
  if (segs.length === 0) return true
  if (segs.length === 1) return segs[0] === 'KnowledgeBase'
  return segs.length === 2 && segs[0] === 'KnowledgeBase' && /^\d{2}_/.test(segs[1] ?? '')
}

/** 剪贴板（复制 / 粘贴）：跨路由与抽屉共享 */
type ClipItem = { path: string; name: string; isDir: boolean }
const clipboard = useState<ClipItem | null>('shell-tree-clipboard', () => null)

// 菜单双形态（交付物第 09 屏）：鼠标右键 = 跟随鼠标的锚点浮层；触屏长按 = 贴底的拇指可达面板。
// 两者的 items 完全同源（下方 menuItems），**不存在第二套权限判断**。
const menu = ref<{ open: boolean; x: number; y: number; target: any | null; mode: 'mouse' | 'touch' }>({
  open: false, x: 0, y: 0, target: null, mode: 'mouse'
})
const renameOpen = ref(false)
// 重命名目标（对话框需要 isDir / 同级节点做重名校验，以及原题名用于确认文案）
const renameTarget = ref<any | null>(null)
// 重命名前拉取的题名：tree 节点只有 name/slug 没有 title，而「是否弹标题确认」要在提交前
// 就把新题名讲清楚，所以打开对话框时先取一次当前题名（失败就退回文件名）
const renameTitle = ref<string>('')
const renameSiblings = computed(() => findSiblings(props.tree, renameTarget.value?.path || ''))
function findSiblings(nodes: TreeNode[], path: string, base = ''): TreeNode[] {
  for (const n of nodes) {
    const p = base ? `${base}/${n.name}` : n.name
    if (n.type === 'dir') {
      if (p === path) return n.children || []
      const deeper = findSiblings(n.children || [], path, p)
      if (deeper.length) return deeper
    }
  }
  return []
}

const openMenu = (
  p: { name: string; path: string; type: 'dir' | 'file'; slug?: string; title?: string; x: number; y: number; children?: any[] },
  mode: 'mouse' | 'touch' = 'mouse'
) => {
  menu.value = { open: true, x: p.x, y: p.y, target: p, mode }
}
provide('shell-tree-menu', openMenu)

const menuItems = computed<MenuItem[]>(() => {
  const t = menu.value.target
  if (!t) return []
  const isDir = t.type === 'dir'
  const structural = isStructural(t.path)
  const canWrite = props.canManage
  const clip = clipboard.value

  const items: MenuItem[] = []
  if (!isDir) {
    items.push({ key: 'open', label: '打开', icon: SquareArrowOutUpRight })
  }
  // 「新建」类操作只对目录有意义（对文件操作会把文件路径当目录）
  if (isDir) {
    items.push({
      key: 'new-note', label: '新建笔记', icon: FilePlus,
      disabled: !canWrite, hint: canWrite ? '在该目录下新建一篇笔记' : '当前角色无写入权限'
    })
    items.push({
      key: 'new-folder', label: '新建子文件夹', icon: FolderPlus,
      disabled: !canWrite, hint: canWrite ? '' : '当前角色无写入权限'
    })
  }
  items.push({
    key: 'rename', label: '重命名', icon: Pencil, divider: true,
    disabled: !canWrite || structural,
    hint: structural ? '结构目录受保护，不可重命名' : (canWrite ? '' : '当前角色无写入权限')
  })
  items.push({
    key: 'copy', label: '复制', icon: Files, disabled: !canWrite,
    hint: canWrite ? '复制后可在目标文件夹右键粘贴' : '当前角色无写入权限'
  })
  if (isDir) {
    items.push({
      key: 'paste', label: clip ? `粘贴「${clip.name}」` : '粘贴', icon: ClipboardPaste,
      disabled: !canWrite || !clip, hint: clip ? '' : '剪贴板为空，请先复制一个文件或文件夹'
    })
  }
  // 标签 · 领域自动分配：文件 = 只判这一篇；文件夹 = 判该目录下全部笔记。
  // 放在内容操作之后、破坏性操作之前（divider 由下面的 delete 提供，这里不再加，避免两条分隔线相邻）。
  items.push({
    key: 'suggest',
    label: '标签 · 领域自动分配',
    icon: Sparkles,
    disabled: !canWrite,
    hint: canWrite
      ? (isDir ? '对该文件夹下全部笔记生成标签/领域建议（待审）' : '对这一篇生成标签/领域建议（待审）')
      : '仅管理员可执行'
  })
  items.push({
    key: 'delete', label: '删除', icon: Trash2, danger: true, divider: true,
    // 非空文件夹不再只给 root：线上这台 vault 的主人常用 admin 权限的访问密钥登录，
    // 「非空文件夹仅初始管理员可删除」等于让删除键对本人永久置灰（用户原话：右键删除文件夹无效）。
    // 破坏面仍然有兜底：结构目录全员红线 + 确认弹窗写明路径与「不可撤销」+ 服务端返回删掉的篇数。
    disabled: !canWrite || structural,
    hint: structural
      ? '结构目录受保护，不可删除'
      : (canWrite ? '文件夹会连同其中的全部笔记一起删除，不可撤销' : '当前角色无写入权限')
  })
  items.push({ key: 'copy-path', label: '复制路径', icon: Link2, divider: true })
  return items
})

const closeMenu = () => { menu.value = { ...menu.value, open: false } }

const refreshTree = async () => { await refreshNuxtData('vault-tree') }

// 重命名收尾（对话框只负责提交，跳转与刷新在这里决定）：
// · 结构树与「最近更新」重新取数；列表页的数据不是 useAsyncData 托管的，靠 notesRev 自增重取；
// · 若改的正是用户当前打开的那篇笔记，必须跟着跳到新 slug —— 旧地址此刻已经不存在，
//   停在上面会让后续保存/加载全部 404（客户端路由会被 createError 中止，页面卡在半渲染状态）。
// · 例外：编辑器开着时不跳。草稿只存在组件内存里，跳走就丢了 —— 让人自己重新打开更安全。
const onRenamed = async (result: { newPath: string; isDir: boolean; wasOpen: boolean }) => {
  await refreshTree()
  await refreshNuxtData(['notes-recent', 'overview'])
  notesRev.value++
  if (!result.wasOpen) return
  if (editorOpen.value) {
    toast.warn('这篇笔记正在编辑中：重命名后请从目录重新打开（旧地址已失效）')
    return
  }
  // 文件夹改名时，用户打开的是它里面的某篇笔记 —— 路径前缀换了、文件名没换
  const openedName = renameTarget.value?.name || ''
  const target = result.isDir ? (openedName ? `${result.newPath}/${openedName}` : '') : result.newPath
  if (!target) return
  const next = `/notes/${target.split('/').map(encodeURIComponent).join('/')}`
  if (decodeURIComponent(route.path) === next) return
  await navigateTo(next)
}

const onMenuSelect = async (key: string) => {
  const t = menu.value.target
  if (!t) return
  try {
    switch (key) {
      case 'open': {
        const slug = (t.slug || t.path || '')
        await navigateTo(`/notes/${slug.split('/').map(encodeURIComponent).join('/')}`)
        break
      }
      case 'new-note':
        emit('new-note', t.path)
        break
      case 'new-folder':
        emit('new-folder', t.path)
        break
      case 'rename': {
        renameTarget.value = t
        // tree 节点带着题名（server/api/vault/tree.get.ts 从 DB 补的），有就直接用：
        // 没有了才退成一次详情请求，省掉打开对话框时的一次往返。
        renameTitle.value = t.title || ''
        renameOpen.value = true
        if (!t.title && t.type !== 'dir') {
          try {
            const slug = (t.slug || t.path || '').split('/').map(encodeURIComponent).join('/')
            const d = await requestFetch<{ note?: { title?: string } }>(`/api/notes/${slug}`)
            renameTitle.value = d?.note?.title || ''
          } catch { /* 预取失败只是少了确认文案，不影响重命名本身 */ }
        }
        break
      }
      case 'copy':
        clipboard.value = { path: t.path, name: t.name, isDir: t.type === 'dir' }
        toast.success(`已复制「${t.name}」，到目标文件夹右键粘贴`)
        break
      case 'paste': {
        const clip = clipboard.value
        if (!clip) break
        await requestFetch('/api/vault/copy', { method: 'POST', body: { path: clip.path, targetDir: t.path } })
        await refreshTree()
        toast.success(`已粘贴「${clip.name}」`)
        break
      }
      case 'delete': {
        const ok = await confirm({
          title: t.type === 'dir' ? '删除文件夹' : '删除笔记',
          message: t.type === 'dir'
            ? `确定删除文件夹「${t.name}」及其中的全部笔记吗？此操作不可撤销。`
            : `确定删除笔记「${t.name}」吗？此操作不可撤销。`,
          detail: t.path,
          confirmText: '删除',
          danger: true
        })
        if (!ok) break
        await requestFetch('/api/vault/nodes', { method: 'DELETE', body: { path: t.path } })
        // 删除会改标签与统计：只刷 vault-tree 时，标签面板还挂着已删笔记的标签、
        // 底部状态栏笔记数不动（useNoteActions 的删除路径刷的是四个键，这里对齐）。
        await refreshNuxtData(['vault-tree', 'sidebar-tags', 'overview'])
        notesRev.value++ // 列表 / 最近更新 / 状态栏统计跟着刷新
        toast.success(`已删除「${t.name}」`)
        // 删掉的正是当前打开的笔记（或它所在的文件夹）→ 退回列表。
        // 否则主界面会继续停在已经不存在的 slug 上：正文还在、实际已删，
        // 用户既看不到提示也留在一个死页面上（详情页菜单删除走的是 removeNote，
        // 那里已有同样的跳转；结构树这条路径此前漏了）。
        const opened = decodeURIComponent(route.path)
        if (opened.startsWith('/notes/')) {
          const openSlug = opened.slice('/notes/'.length)
          const gone = t.type === 'dir'
            ? (openSlug === t.path || openSlug.startsWith(`${t.path}/`))
            : openSlug === (t.slug || t.path)
          if (gone) await navigateTo('/notes')
        }
        break
      }
      case 'suggest': {
        // 文件 → 只判这一篇；文件夹 → 判该目录下全部笔记（分页收集 slug）
        const slugs = t.type === 'dir' ? await collectSlugsInDir(t.path) : [(t.slug || t.path)]
        if (!slugs.length) {
          toast.warn(t.type === 'dir' ? '该文件夹下没有笔记' : '这篇笔记没有可判定的路径')
          break
        }
        await reviewForSlugs(slugs)
        break
      }
      case 'copy-path':
        await navigator.clipboard.writeText(t.type === 'dir' ? t.path : (t.slug || t.path))
        toast.success('路径已复制到剪贴板')
        break
    }
  } catch (e: any) {
    // 带上状态码：403「越权」、404「路径不存在」、500「文件系统拒绝」必须能区分，
    // 否则用户只能看到一句「操作失败」，无法判断是权限还是删不掉。
    const status = e?.statusCode || e?.status || e?.response?.status || 0
    toast.error(status ? `${e?.data?.message || '操作失败'}（HTTP ${status}）` : (e?.data?.message || '操作失败'))
  }
}

// 点到了置灰的菜单项：把 hint 明确说出来。以前 TreeContextMenu 用原生 disabled，
// 浏览器连 click 都不派发，于是「右键 → 删除 → 毫无反应」既没有日志也没有提示。
const onMenuBlocked = (item: MenuItem) => {
  toast.warn(item.hint || `「${item.label}」当前不可用`)
}

// 重命名完成后的收尾就在上面的 onRenamed（对话框只负责提交，跳转与刷新在这里决定）。
</script>

<template>
  <aside
    class="h-full w-full flex flex-col min-h-0 border-r border-line bg-surface-2"
  >
    <!-- 头部：Vault 名 + 计数 + 过滤 -->
    <div class="px-3 pt-3 pb-2 border-b border-line space-y-2 shrink-0">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-ds-sm font-semibold text-ink truncate">Garden Vault</span>
          <span class="text-xs font-mono text-ink-3 px-1.5 py-0.5 rounded-full bg-surface-3 shrink-0">{{ totalNotes }}</span>
        </div>
        <div v-if="canManage" class="flex items-center gap-1 shrink-0">
          <button
            class="w-7 h-7 rounded-ctl flex items-center justify-center text-ink-3 hover:text-accent-text hover:bg-surface-3 transition-colors duration-micro"
            title="导入笔记（.md / .markdown / .txt，单文件 ≤ 5MB）"
            @click="emit('import')"
          >
            <Upload class="w-3.5 h-3.5" />
          </button>
          <button
            class="w-7 h-7 rounded-ctl flex items-center justify-center text-ink-3 hover:text-accent-text hover:bg-surface-3 transition-colors duration-micro"
            title="新建文件夹（vault 顶层）"
            @click="emit('new-folder', '')"
          >
            <FolderPlus class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div class="relative">
        <!-- 不用 v-model：v-model 会在每次 input（含拼音输入中间态）就写回，绕不过 IME 守卫 -->
        <input
          :value="queryInput"
          type="text"
          placeholder="过滤笔记…"
          class="w-full bg-surface border border-line-strong rounded-ctl pl-8 pr-7 py-1.5 text-ds-sm text-ink placeholder-ink-3 focus:border-accent transition-colors duration-micro"
          @input="onQueryInput"
          @compositionstart="onQueryCompositionStart"
          @compositionend="onQueryCompositionEnd"
        />
        <Filter class="w-3.5 h-3.5 absolute left-2.5 top-2 text-ink-3" />
        <button v-if="queryInput" class="absolute right-2 top-2 text-ink-3 hover:text-ink" title="清除" @click="resetQuery">
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- 分段面板 -->
    <div class="px-3 py-2 shrink-0">
      <div class="flex items-center gap-0.5 p-0.5 rounded-ctl bg-surface-3" role="tablist">
        <button
          v-for="p in PANELS"
          :key="p.key"
          role="tab"
          :aria-selected="panel === p.key"
          class="flex-1 flex items-center justify-center gap-1 h-7 rounded-xs text-xs font-semibold transition-colors duration-micro"
          :class="panel === p.key ? 'bg-surface text-ink shadow-ds1' : 'text-ink-3 hover:text-ink'"
          @click="panel = p.key"
        >
          <component :is="p.icon" class="w-3 h-3" />{{ p.label }}
        </button>
      </div>
    </div>

    <!-- 面板内容（内部滚动） -->
    <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
      <template v-if="panel === 'tree'">
        <!-- 树改成客户端取数后，首屏有一小段真空期：给骨架而不是「空 vault」 -->
        <div v-if="!tree.length && treeError" class="px-2 py-6 text-center space-y-2">
          <p class="text-xs text-ink-3">目录树没能加载出来</p>
          <button class="text-xs text-accent-text hover:underline transition-colors duration-micro" @click="emit('reload-tree')">
            重试
          </button>
        </div>
        <ul v-else-if="!tree.length && (treePending || !mounted)" class="space-y-1.5 px-1 py-2" aria-busy="true">
          <li v-for="i in 6" :key="i" class="h-6 rounded-xs bg-surface-3 animate-pulse" />
        </ul>
        <div v-else-if="filterEmpty" class="px-2 py-6 text-center space-y-2">
          <!-- 说清「只是这棵树里没有」，并给出全库搜索这条路（注释必须在本元素内：
               夹在 v-else-if 分支之间的注释会让 Vue 认为链被断开，编译报错） -->
          <p class="text-xs text-ink-3">当前树中没有匹配</p>
          <p class="text-ds-xs font-mono text-[color:var(--ink-3-80)] break-all">「{{ filterKeyword }}」</p>
          <button
            class="text-xs text-accent-text hover:underline transition-colors duration-micro"
            @click="searchAllNotes"
          >
            在全部笔记中搜索
          </button>
        </div>
        <FileTree
          v-else
          :nodes="filteredTree"
          :query="query"
          :current-slug="currentSlug"
        />
      </template>
      <template v-else-if="panel === 'dir'">
        <!-- 目录面板走 /api/overview：没回来之前不能先说「未发现目录」 -->
        <ul v-if="!sections.length && (sectionsPending || !mounted)" class="space-y-1.5 px-1 py-2" aria-busy="true">
          <li v-for="i in 6" :key="i" class="h-6 rounded-xs bg-surface-3 animate-pulse" />
        </ul>
        <div v-else-if="!sections.length && sectionsError" class="px-2 py-6 text-center space-y-2">
          <p class="text-xs text-ink-3">分类目录没能加载出来</p>
          <button class="text-xs text-accent-text hover:underline transition-colors duration-micro" @click="reloadOverview">
            重试
          </button>
        </div>
        <FacetList v-else :facets="sections" :active-dir="activeDir" />
      </template>
      <template v-else>
        <ul v-if="!tagGroups.length && (tagsPending || !mounted)" class="space-y-2 px-1 py-2" aria-busy="true">
          <li v-for="i in 8" :key="i" class="h-5 rounded-xs bg-surface-3 animate-pulse" />
        </ul>
        <TagGroups v-else :groups="tagGroups" :active-tag="activeTag" />
      </template>
    </div>

    <!-- 剪贴板提示条（spec 6：复制 / 粘贴的可见状态） -->
    <div
      v-if="clipboard"
      class="px-3 py-2 border-t border-line flex items-center gap-2 shrink-0 bg-[var(--accent-soft)]"
    >
      <ClipboardPaste class="w-3.5 h-3.5 text-accent-text shrink-0" />
      <span class="flex-1 text-xs text-ink truncate" :title="clipboard.path">已复制：{{ clipboard.name }}</span>
      <button class="text-xs text-ink-3 hover:text-ink shrink-0 transition-colors duration-micro" @click="clipboard = null">
        取消
      </button>
    </div>

    <!-- 结构树操作菜单：鼠标右键走锚点浮层，触屏长按走底部面板（同一份 menuItems） -->
    <TreeContextMenu
      v-if="menu.mode === 'mouse'"
      :open="menu.open"
      :x="menu.x"
      :y="menu.y"
      :items="menuItems"
      @select="onMenuSelect"
      @blocked="onMenuBlocked"
      @close="closeMenu"
    />
    <ActionSheet
      v-else
      :open="menu.open"
      :items="menuItems"
      :title="menu.target?.name || ''"
      :subtitle="menu.target?.path || ''"
      @update:open="(v: boolean) => { if (!v) closeMenu() }"
      @select="onMenuSelect"
    />
    <RenameDialog
      v-model:open="renameOpen"
      :path="renameTarget?.path || ''"
      :is-dir="renameTarget?.type === 'dir'"
      :old-title="renameTitle"
      :siblings="renameSiblings"
      @renamed="onRenamed"
    />

    <!-- 底部同步状态（真实三态）：同步中… / 已同步 · HH:mm / 同步失败 -->
    <div class="px-3 py-2 border-t border-line text-xs text-ink-3 flex items-center justify-between gap-2 shrink-0">
      <span
        class="flex items-center gap-1.5 min-w-0"
        :title="syncPhase === 'error' ? '目录树没有取到：可在结构面板点「重试」，或刷新页面' : syncText"
      >
        <span
          class="w-1.5 h-1.5 rounded-full shrink-0"
          :class="syncPhase === 'error'
            ? 'bg-[var(--danger)]'
            : ['bg-evergreen', syncPhase === 'loading' ? 'animate-pulse' : '']"
        ></span>
        <span class="truncate">{{ syncText }}</span>
      </span>
      <span class="font-mono tabular-nums shrink-0">{{ stats.total }} 篇 · {{ stats.links }} 连接</span>
    </div>

    <!-- 拖拽调宽手柄由 AppShell 提供（sidebar 右侧独立 1px 列），此处不再重复 -->
  </aside>
</template>
