<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'

/**
 * 统一响应式主壳（收敛原 AppShellV1 / Minimal / Editorial / Workbench 四套独立外壳）：
 * - 三档常驻布局：browse（经典双栏） / reading（极简阅读） / workbench（三栏工作台）
 * - 一层独立沉浸开关：immersive（隐藏图标栏与中栏、收起侧栏，聚焦阅读/写作）
 * - 全套 10 皮肤共用 .app-shell + .skin-ambient，彻底消除 KeepAlive 失活壳监听与多倍请求。
 */
const route = useRoute()
const { me } = useAuth()
const { canManage } = useRoles()
const { isNarrow } = useViewport()
const { layoutMode, isImmersive, isWorkbench } = useAppVersion()
const {
  tree, treePending, treeError, tagsPending, sectionsPending, sectionsError,
  reloadTree, totalNotes, sections, tagGroups, stats
} = useFacets()

const commandOpen = useState<boolean>('shell-command-open', () => false)
const sidebarOpen = useState<boolean>('shell-sidebar-open', () => true)
const editorOpen = useState<boolean>('shell-editor-open', () => false)
const headerActionsReady = useState<boolean>('shell-header-ready', () => false)
const revealSlug = useState<string>('shell-reveal-slug', () => '')
const newNoteModalOpen = useState<boolean>('shell-new-note-open', () => false)
const newNoteDir = useState<string>('shell-new-note-dir', () => '')
const newFolderModalOpen = useState<boolean>('shell-new-folder-open', () => false)
const newFolderDir = useState<string>('shell-new-folder-dir', () => '')
const { openDialog: openImportDialog } = useImportDialog()

const scrollEl = ref<HTMLElement | null>(null)
const fabOpen = ref(false)
const { hidden: fabHidden } = useScrollActivity(scrollEl)

// 根据布局模式同步默认侧栏展开态（仅在桌面端且非窄屏时）
watch(
  [layoutMode, isImmersive, isNarrow],
  ([mode, imm, narrow]) => {
    if (narrow) {
      sidebarOpen.value = false
      return
    }
    if (imm || mode === 'reading') sidebarOpen.value = false
    else sidebarOpen.value = true
  },
  { immediate: true }
)

// 「在结构树中定位」触发时确保侧栏展开
watch(revealSlug, (val) => {
  if (val) sidebarOpen.value = true
})

// 路由切换时窄屏自动收起抽屉和 FAB 菜单，并平滑复位主区滚动位置（仅 path 变化时）
watch(
  () => route.fullPath,
  () => {
    fabOpen.value = false
    if (isNarrow.value) sidebarOpen.value = false
  }
)
watch(
  () => route.path,
  () => {
    nextTick(() => {
      if (scrollEl.value) scrollEl.value.scrollTop = 0
    })
  }
)

const isLibraryRoute = computed(() =>
  route.path === '/' || route.path === '/notes' || route.path.startsWith('/notes/')
)
const showWorkbenchMid = computed(() =>
  isWorkbench.value && !isImmersive.value && isLibraryRoute.value
)

const currentSlug = computed(() =>
  route.path.startsWith('/notes/') ? decodeURIComponent(route.path.slice('/notes/'.length)) : ''
)
const activeTag = computed(() => (typeof route.query.tag === 'string' ? route.query.tag : ''))
const activeDir = computed(() => (typeof route.query.dir === 'string' ? route.query.dir : ''))

const pathLabel = computed(() => {
  if (currentSlug.value) {
    const segs = currentSlug.value.split('/').filter(Boolean)
    return segs.length > 1 ? segs.slice(0, -1).join(' / ') : '根目录'
  }
  if (route.path === '/browse') return '分类索引'
  if (route.path.startsWith('/admin')) return canManage.value ? '管理后台' : '我的密钥'
  if (activeDir.value) return activeDir.value
  if (activeTag.value) return `#${activeTag.value}`
  return 'Garden Vault'
})

const accountLabel = computed(() => me.value?.label?.trim() || '账户')
const accountInitial = computed(() => [...accountLabel.value][0] || '账')

const openNewNote = (dir = '') => {
  fabOpen.value = false
  newNoteDir.value = typeof dir === 'string' ? dir : ''
  newNoteModalOpen.value = true
}
const openNewFolder = (dir = '') => {
  fabOpen.value = false
  newFolderDir.value = typeof dir === 'string' ? dir : ''
  newFolderModalOpen.value = true
}
const openImport = (dir = '') => {
  fabOpen.value = false
  openImportDialog(typeof dir === 'string' ? dir : '')
}

const logout = async () => {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await navigateTo('/login')
}

const onKeydown = (e: KeyboardEvent) => {
  const target = e.target as HTMLElement | null
  const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    commandOpen.value = !commandOpen.value
    return
  }
  if (mod && (e.key.toLowerCase() === 'b' || e.key === '\\')) {
    e.preventDefault()
    sidebarOpen.value = !sidebarOpen.value
    return
  }
  if (e.key === '/' && !typing && !mod && !e.altKey) {
    e.preventDefault()
    commandOpen.value = true
    return
  }
  if (e.key === 'Escape' && isNarrow.value && sidebarOpen.value) {
    sidebarOpen.value = false
  }
}

const onCustomNewNote = () => openNewNote('')

onMounted(() => {
  headerActionsReady.value = true
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('garden:new-note', onCustomNewNote)
})
onBeforeUnmount(() => {
  headerActionsReady.value = false
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('garden:new-note', onCustomNewNote)
})
</script>

<template>
  <div
    class="app-shell h-[100dvh] w-full flex overflow-hidden relative bg-canvas text-ink"
    :data-layout="layoutMode"
    :data-immersive="isImmersive ? '1' : '0'"
    data-shell="unified"
  >
    <!-- 10 套皮肤共用环境光/纸纹/网格背景层 -->
    <div class="skin-ambient" aria-hidden="true" />

    <!-- 桌面最左侧图标栏（沉浸模式平滑收起，告别硬闪） -->
    <div
      class="hidden sm:flex shrink-0 h-full overflow-hidden transition-[width,opacity] duration-drawer ease-dawn"
      :class="isImmersive ? 'w-0 opacity-0 pointer-events-none' : 'w-[var(--rail-w)] opacity-100'"
      :inert="isImmersive"
    >
      <RailNav
        class="flex shrink-0"
        :sidebar-open="sidebarOpen"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
        @logout="logout"
      />
    </div>

    <!-- 右侧主骨架：顶栏 +（侧栏 / 工作台中栏 / 主滚动区）+ 手机底栏 -->
    <div class="flex-1 min-w-0 h-full flex flex-col relative">
      <ShellHeader
        :sidebar-open="sidebarOpen"
        :path-label="pathLabel"
        :can-manage="canManage"
        :account-label="accountLabel"
        :account-initial="accountInitial"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
        @open-search="commandOpen = true"
        @new-note="openNewNote('')"
        @new-folder="openNewFolder('')"
        @open-import="openImport"
        @logout="logout"
      />

      <div class="flex-1 min-h-0 flex relative overflow-hidden">
        <ShellSidebar
          :open="sidebarOpen"
          :is-narrow="isNarrow"
          :tree="(tree as any)?.tree || []"
          :sections="sections"
          :tag-groups="tagGroups"
          :stats="stats"
          :total-notes="totalNotes"
          :can-manage="canManage"
          :active-tag="activeTag"
          :active-dir="activeDir"
          :current-slug="currentSlug"
          :tree-pending="treePending"
          :tree-error="!!treeError"
          :tags-pending="tagsPending"
          :sections-pending="sectionsPending"
          :sections-error="!!sectionsError"
          @close="sidebarOpen = false"
          @reload-tree="reloadTree"
          @new-note="openNewNote"
          @new-folder="openNewFolder"
          @import="openImport"
        />

        <!-- 工作台中栏（仅 workbench 且非沉浸且库路由下挂载） -->
        <ShellWorkbenchListPane
          v-if="showWorkbenchMid"
          :current-slug="currentSlug"
          :active="showWorkbenchMid"
        />

        <!-- 唯一主滚动容器（背景透明以透出皮肤环境光） -->
        <main
          ref="scrollEl"
          data-scroll-root
          class="flex-1 min-w-0 h-full overflow-y-auto bg-transparent"
        >
          <!-- 窄屏工作台详情页返回列表快捷条 -->
          <div v-if="isWorkbench && isNarrow && currentSlug" class="px-4 pt-3">
            <NuxtLink
              to="/notes"
              class="inline-flex items-center gap-1.5 text-ds-xs text-ink-3 hover:text-ink transition-colors duration-micro"
            >
              <ArrowLeft :size="14" />返回笔记列表
            </NuxtLink>
          </div>
          <slot />
        </main>

        <!-- 手机端悬浮新建按钮 -->
        <AppFab
          v-if="canManage && !editorOpen"
          v-model:open="fabOpen"
          :hidden="fabHidden"
          @note="openNewNote('')"
          @folder="openNewFolder('')"
          @import="openImport"
        />
      </div>

      <!-- 手机端底部 TabBar（编辑态让位） -->
      <BottomTabBar v-if="!editorOpen" />
    </div>
  </div>
</template>
