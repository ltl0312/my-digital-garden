<script setup lang="ts">
import { Folder, FolderOpen, ChevronRight, FileText } from 'lucide-vue-next'
import { useLongPress, LONG_PRESS_CLASS } from '~/composables/useLongPress'

// FileTree（spec ch.6）：单根提升 · 递归计数徽章 · 折叠双重信号（箭头旋转 90° + 文件夹实底着色）
// · 过滤时保留命中子树的父级 · 当前笔记高亮
// 本组件**只负责展示与折叠**，不负责新建：这里曾有一套「目录内联新建」（startCreate + 输入框），
// 但没有任何入口能把 creating 置上，属于不可达的死代码（2026-10 清理）。新建笔记的真实路径是
// 结构树右键 → ContextSidebar 的 'new-note' → layouts/default.vue 的 startCreateNoteIn（顶栏弹窗），
// 因此名称规则（useNameRule）与 useCreateNote 都不需要出现在这里。

interface TreeNode {
  name: string
  type: 'dir' | 'file'
  slug?: string
  /** 成熟度：/api/vault/tree 的文件节点会带上，用于行尾色点 */
  maturity?: string
  /** 笔记题名（frontmatter.title 或文件名派生）：随节点透传给重命名对话框，
   *  用于判断「改文件名是否连题名一起改」 */
  title?: string
  children?: TreeNode[]
}

const props = defineProps<{
  nodes: TreeNode[]
  /** 过滤词：过滤态下自动展开命中路径 */
  query?: string
  /** 当前打开的笔记 slug（用于高亮） */
  currentSlug?: string
  /** 父级路径前缀（递归时传入） */
  base?: string
}>()

const route = useRoute()
// 右键菜单：FileTree 是自递归组件，逐层 emit 会把事件停在中间层；
// 由 ContextSidebar provide 一个 handler，任意层级直接调用（payload 带节点与鼠标坐标）
type MenuPayload = { name: string; path: string; type: 'dir' | 'file'; slug?: string; title?: string; x: number; y: number; children?: TreeNode[] }
/** 'mouse' = 右键锚点菜单；'touch' = 触屏长按的底部面板。同一份菜单项，只是呈现范式不同 */
type MenuMode = 'mouse' | 'touch'
const openMenu = inject<((p: MenuPayload, mode?: MenuMode) => void) | null>('shell-tree-menu', null)
const payloadOf = (node: TreeNode, path: string, x: number, y: number): MenuPayload => ({
  name: node.name,
  path,
  type: node.type,
  slug: node.slug,
  title: node.title,
  x,
  y,
  children: node.children
})
const onContextMenu = (node: TreeNode, path: string, ev: MouseEvent) => {
  if (!openMenu) return
  openMenu(payloadOf(node, path, ev.clientX, ev.clientY), 'mouse')
}
// 折叠态必须跨递归层级共享：FileTree 是自递归组件，每个实例各有自己的 setup 作用域，
// 若用局部 ref，则「展开某目录」只对本层生效、子实例仍是全折叠（reveal 会只展开第一层）。
// 再往上还有两层要求，见 useStickyList 的注释：切面板不能丢（useState 共享）、
// 刷新与第二天打开要记得（localStorage 持久化）。早先只有 useState，于是 F5 一次就全收。
const stickyExpanded = useStickyList('shell-tree-expanded', 'garden-tree-expanded')
const expandedArr = stickyExpanded.list
const expanded = computed(() => new Set(expandedArr.value))
const setExpanded = (s: Set<string>) => { expandedArr.value = [...s] }
// 「在结构树中定位」（spec 5.4）：由外部写入 slug，本组件展开全部祖先并滚动高亮
const revealSlug = useState<string>('shell-reveal-slug', () => '')
const flashSlug = ref('')

/** 返回从根到该文件的全部祖先目录路径；未命中返回 null */
const chainTo = (nodes: TreeNode[], target: string, base = ''): string[] | null => {
  for (const n of nodes) {
    const p = base ? `${base}/${n.name}` : n.name
    if (n.type === 'dir') {
      const deeper = chainTo(n.children || [], target, p)
      if (deeper) return [p, ...deeper]
    } else if (n.slug === target) {
      return []
    }
  }
  return null
}

const reveal = (target: string) => {
  const chain = chainTo(props.nodes, target)
  if (!chain) return
  const next = new Set(expanded.value)
  chain.forEach(p => next.add(p))
  setExpanded(next)
  flashSlug.value = target
  nextTick(() => {
    const sel = `[data-tree-slug="${target.replace(/"/g, '\\"')}"]`
    document.querySelector(sel)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  })
  setTimeout(() => { if (flashSlug.value === target) flashSlug.value = '' }, 1800)
}

// 只有最外层实例响应（递归实例带 base）
watch(revealSlug, (v) => {
  if (v && props.base === undefined) reveal(v)
})
onMounted(() => {
  if (props.base === undefined && revealSlug.value) reveal(revealSlug.value)
})

// 单根提升：vault 只有一个顶层目录时，直接展开它（不显示多余的一层）
// 必须限定在最外层实例（props.base === undefined）：FileTree 是自递归组件，子实例的 nodes
// 是该目录的子节点数组，只要某目录「只有一个子目录」，子实例同样满足 length === 1 —— 那个
// 子目录就会被当成提升根而恒展开、点不动（用户反馈的 速记/2026、skills/obsidian-manager
// 折叠不了就是这个原因：它们的父目录下确实只有它们一个子目录）。
const promoted = computed(() => {
  // 先取下标再判空：既是 noUncheckedIndexedAccess 的要求，也让下方 promoted.root
  // 的类型收敛为 TreeNode（否则整个根行模板都会报「possibly undefined」）
  const first = props.nodes[0]
  if (props.base === undefined && props.nodes.length === 1 && first?.type === 'dir') {
    return { root: first, children: first.children || [] }
  }
  return null
})

// 提升根目录后，子层路径前缀必须带上被提升的根名 —— 否则第二层路径会丢掉第一段
// （例如 03_Knowledge/后端，与树里真实的 vault 相对路径 KnowledgeBase/03_Knowledge/后端 不一致，
//  任何按路径定位/展开的逻辑都会失配）
const rootPath = computed(() => {
  if (!promoted.value) return ''
  const name = promoted.value.root.name
  return props.base ? `${props.base}/${name}` : name
})

/** 节点的完整 vault 相对路径：递归实例用 base，根实例在被提升时用提升后的根路径 */
const pathOf = (node: TreeNode) => {
  const prefix = props.base !== undefined ? props.base : rootPath.value
  return prefix ? `${prefix}/${node.name}` : node.name
}

const activeSlug = computed(() => props.currentSlug || decodeURIComponent(route.path.replace(/^\/notes\//, '')))

// 过滤态判定必须用 trim 后的值：传进来的 query 若是空白串（如输入框里只有一个空格），
// 会让每个目录都恒为「展开」且点不动（用户反馈的「文件夹关闭不了」就是这个）
const hasQuery = computed(() => !!props.query?.trim())

// 提升根的默认展开态：默认展开（刷新后依旧展开，避免整棵树空空），但必须能被折叠。
// 不能用 `path === rootPath` 恒真 —— 那样点击 toggle 就完全无效，是死按钮。
const promotedCollapsed = useStickyFlag('shell-promoted-collapsed', 'garden-tree-promoted-collapsed')

const isExpanded = (path: string) => {
  if (expanded.value.has(path)) return true
  if (hasQuery.value) return true
  if (promoted.value && path === rootPath.value) return !promotedCollapsed.value
  return false
}

const toggle = (path: string) => {
  const next = new Set(expanded.value)
  // 提升根：翻转「默认展开」标记（同时清掉显式展开记录，保证两次点击状态一致）
  if (promoted.value && props.base === undefined && path === rootPath.value) {
    next.delete(path)
    setExpanded(next)
    promotedCollapsed.value = !promotedCollapsed.value
    return
  }
  if (next.has(path)) next.delete(path)
  else next.add(path)
  setExpanded(next)
}

// 仅根实例构建一次整树节点反查表与文件计数缓存，供全部递归子实例复用，避免每层 O(N) 重算
const inheritedFileCounts = inject<ComputedRef<WeakMap<TreeNode, number>> | null>('shell-tree-counts', null)
const localFileCounts = computed(() => {
  if (inheritedFileCounts) return inheritedFileCounts.value
  const map = new WeakMap<TreeNode, number>()
  const count = (arr?: TreeNode[]): number => {
    if (!arr) return 0
    let sum = 0
    for (const n of arr) {
      if (n.type === 'file') sum += 1
      else {
        const sub = count(n.children)
        map.set(n, sub)
        sum += sub
      }
    }
    return sum
  }
  count(props.nodes)
  return map
})
if (!inheritedFileCounts && props.base === undefined) {
  provide('shell-tree-counts', localFileCounts)
}

const inheritedNodeMap = inject<ComputedRef<Map<string, TreeNode>> | null>('shell-tree-nodemap', null)
const nodeByPath = computed(() => {
  if (inheritedNodeMap) return inheritedNodeMap.value
  const map = new Map<string, TreeNode>()
  const walk = (arr: TreeNode[], prefix: string) => {
    for (const n of arr) {
      const p = prefix ? `${prefix}/${n.name}` : n.name
      map.set(p, n)
      if (n.type === 'dir') walk(n.children || [], p)
    }
  }
  const p = promoted.value
  if (p?.root) {
    map.set(rootPath.value, p.root)
    walk(p.children, rootPath.value)
  } else {
    walk(props.nodes, '')
  }
  return map
})
if (!inheritedNodeMap && props.base === undefined) {
  provide('shell-tree-nodemap', nodeByPath)
}

const longPress = useLongPress((el, e) => {
  if (!openMenu) return
  const path = el.dataset.treePath || ''
  const node = nodeByPath.value.get(path)
  if (!node) return
  openMenu(payloadOf(node, path, e.clientX, e.clientY), 'touch')
})

const countFiles = (node: TreeNode): number => localFileCounts.value.get(node) ?? 0
</script>

<template>
  <div>
    <!-- 单根提升后的根行（可折叠，计数递归） -->
    <div v-if="promoted" class="mb-0.5">
      <div
        class="group flex items-center gap-1.5 px-2 py-1.5 rounded-ctl cursor-pointer transition-colors duration-micro"
        :class="[isExpanded(rootPath) ? 'text-ink' : 'text-ink-2 hover:text-ink hover:bg-surface-3', LONG_PRESS_CLASS]"
        :aria-expanded="isExpanded(rootPath)"
        :title="promoted.root.name"
        :data-tree-path="rootPath"
        @click="toggle(rootPath)"
        @click.capture="longPress.onClickCapture($event)"
        @pointerdown="longPress.onPointerdown($event)"
        @pointermove="longPress.onPointermove($event)"
        @pointerup="longPress.onPointerup($event)"
        @pointercancel="longPress.onPointercancel($event)"
        @contextmenu.prevent="onContextMenu(promoted.root, rootPath, $event)"
      >
        <ChevronRight
          class="w-3 h-3 shrink-0 transition-transform duration-base ease-dawn"
          :class="isExpanded(rootPath) ? 'rotate-90 text-accent-text' : 'text-ink-3'"
        />
        <FolderOpen v-if="isExpanded(rootPath)" class="w-3.5 h-3.5 text-accent-text shrink-0" />
        <Folder v-else class="w-3.5 h-3.5 text-ink-3 shrink-0" />
        <span class="flex-1 text-ds-sm font-semibold truncate">{{ promoted.root.name }}</span>
        <span class="text-xs font-mono text-ink-3 tabular-nums px-1.5 rounded-full bg-surface-3">{{ countFiles(promoted.root) }}</span>
      </div>
    </div>

    <ul class="space-y-0.5" :class="promoted ? 'pl-3' : ''">
      <li v-for="node in (promoted ? promoted.children : nodes)" :key="pathOf(node)">
        <!-- 目录 -->
        <div v-if="node.type === 'dir'" class="group">
          <div
            class="flex items-center gap-1.5 px-2 py-1.5 rounded-ctl cursor-pointer transition-colors duration-micro"
            :class="[isExpanded(pathOf(node)) ? 'text-ink' : 'text-ink-2 hover:text-ink hover:bg-surface-3', LONG_PRESS_CLASS]"
            :aria-expanded="isExpanded(pathOf(node))"
            :title="node.name"
            :data-tree-path="pathOf(node)"
            @click="toggle(pathOf(node))"
            @click.capture="longPress.onClickCapture($event)"
            @pointerdown="longPress.onPointerdown($event)"
            @pointermove="longPress.onPointermove($event)"
            @pointerup="longPress.onPointerup($event)"
            @pointercancel="longPress.onPointercancel($event)"
            @contextmenu.prevent="onContextMenu(node, pathOf(node), $event)"
          >
            <!-- 折叠双重信号：箭头旋转 90° + 文件夹实底着色 -->
            <ChevronRight
              class="w-3 h-3 shrink-0 transition-transform duration-base ease-dawn"
              :class="isExpanded(pathOf(node)) ? 'rotate-90 text-accent-text' : 'text-ink-3'"
            />
            <FolderOpen v-if="isExpanded(pathOf(node))" class="w-3.5 h-3.5 text-accent-text shrink-0" />
            <Folder v-else class="w-3.5 h-3.5 text-ink-3 shrink-0" />
            <span class="flex-1 text-ds-sm truncate">{{ node.name }}</span>
            <span class="text-xs font-mono text-ink-3 tabular-nums px-1.5 rounded-full bg-surface-3">{{ countFiles(node) }}</span>
          </div>

          <Transition name="tree-expand">
            <div v-if="isExpanded(pathOf(node))" class="mt-0.5 ml-2.5 pl-2.5 border-l border-line">
              <FileTree
                :nodes="node.children || []"
                :query="query"
                :current-slug="currentSlug"
                :base="pathOf(node)"
              />
            </div>
          </Transition>
        </div>

        <!-- 文件 -->
        <NuxtLink
          v-else
          :to="`/notes/${(node.slug || '').split('/').map(encodeURIComponent).join('/')}`"
          :data-tree-slug="node.slug"
          :data-tree-path="pathOf(node)"
          class="group flex items-center gap-1.5 px-2 py-1.5 rounded-ctl text-ds-sm transition-colors duration-micro relative"
          :class="[
            activeSlug === node.slug
              ? 'bg-[var(--accent-soft)] text-ink font-semibold'
              : 'text-ink-2 hover:text-ink hover:bg-surface-3',
            flashSlug && flashSlug === node.slug ? 'ring-2 ring-accent' : '',
            LONG_PRESS_CLASS
          ]"
          :title="node.slug"
          @click.capture="longPress.onClickCapture($event)"
          @pointerdown="longPress.onPointerdown($event)"
          @pointermove="longPress.onPointermove($event)"
          @pointerup="longPress.onPointerup($event)"
          @pointercancel="longPress.onPointercancel($event)"
          @contextmenu.prevent="onContextMenu(node, pathOf(node), $event)"
        >
          <span
            v-if="activeSlug === node.slug"
            class="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r bg-accent"
          ></span>
          <FileText class="w-3.5 h-3.5 shrink-0" :class="activeSlug === node.slug ? 'text-accent-text' : 'text-ink-3'" />
          <span class="flex-1 truncate">{{ node.name }}</span>
          <span
            v-if="node.maturity"
            class="w-1.5 h-1.5 rounded-full shrink-0"
            :class="node.maturity === 'EVERGREEN' ? 'bg-evergreen' : node.maturity === 'GROWING' ? 'bg-growing' : 'bg-seedling'"
            :title="node.maturity === 'EVERGREEN' ? '常青' : node.maturity === 'GROWING' ? '成长' : '幼苗'"
          ></span>
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
