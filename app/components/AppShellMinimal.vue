<script setup lang="ts">
import { Plus, ChevronDown, Settings, KeyRound, LogOut, Menu as MenuIcon, Sparkles, Sun, Moon, FileText, Compass } from 'lucide-vue-next'

const { isDark, toggleTheme } = useTheme()
const { skin, setSkin } = useSkin()
const { restoreShellScroll } = useAppVersion()
const { me } = useAuth()
const { canManage } = useRoles()
const { openDialog: openImportDialog } = useImportDialog()
const { createAndOpen } = useCreateNote()
const { open: suggestReviewOpen, onlyIds: suggestReviewOnlyIds } = useSuggestionReview()
const { tree, treePending, treeError, tagsPending, sectionsPending, sectionsError, reloadTree, totalNotes, sections, tagGroups, stats } = useFacets()
const route = useRoute()
const { isNarrow } = useViewport()

const omni = ref<{ focus: () => void } | null>(null)
const drawerOpen = ref(!isNarrow.value)
const userMenuOpen = ref(false)
const userMenuTrigger = ref<HTMLButtonElement | null>(null)
const createMenuOpen = ref(false)
const newNoteOpen = ref(false)
const newTitle = ref('')
const newSubmitting = ref(false)
const headerActionsReady = useState<boolean>('shell-header-ready', () => false)
const skinLabel = computed(() => skin.value === 'aurora' ? '流光' : '经典')
const accountLabel = computed(() => me.value?.label?.trim() || '账户')
const accountInitial = computed(() => [...accountLabel.value][0] || '账')
const currentSlug = computed(() => route.path.startsWith('/notes/') ? decodeURIComponent(route.path.slice('/notes/'.length)) : '')
const activeTag = computed(() => typeof route.query.tag === 'string' ? route.query.tag : '')
const activeDir = computed(() => typeof route.query.dir === 'string' ? route.query.dir : '')

const logout = async () => {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await navigateTo('/login')
}
const openNewNote = () => { createMenuOpen.value = false; newTitle.value = ''; newNoteOpen.value = true }
const submitNewNote = async () => {
  const title = newTitle.value.trim()
  if (!title || newSubmitting.value) return
  newSubmitting.value = true
  try { newNoteOpen.value = false; await createAndOpen('', title) }
  finally { newSubmitting.value = false }
}
const closeUserMenu = (restoreFocus = false) => {
  userMenuOpen.value = false
  if (restoreFocus) nextTick(() => userMenuTrigger.value?.focus())
}
const onUserSelect = (key: string) => {
  closeUserMenu()
  if (key === 'account') navigateTo('/admin')
  else if (key === 'skin') setSkin(skin.value === 'aurora' ? 'dawn' : 'aurora')
  else if (key === 'theme') toggleTheme()
  else if (key === 'logout') logout()
}
const onKeydown = (e: KeyboardEvent) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); omni.value?.focus() }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); drawerOpen.value = !drawerOpen.value }
  if (e.key === 'Escape') {
    if (userMenuOpen.value) closeUserMenu(true)
    createMenuOpen.value = false
    if (isNarrow.value) drawerOpen.value = false
  }
}
const onDocClick = (e: MouseEvent) => {
  const el = e.target as HTMLElement
  if (!el.closest('[data-create-menu]')) createMenuOpen.value = false
  if (!el.closest('[data-user-menu]') && userMenuOpen.value) closeUserMenu()
}
const onNewNoteEvent = () => openNewNote()
const onSuggestApplied = async () => refreshNuxtData(['vault-tree', 'sidebar-tags', 'overview', 'notes-recent'])
onActivated(() => restoreShellScroll('minimal'))
onMounted(() => {
  headerActionsReady.value = true
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('click', onDocClick)
  window.addEventListener('garden:new-note', onNewNoteEvent)
  if (isNarrow.value) drawerOpen.value = false
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('click', onDocClick)
  window.removeEventListener('garden:new-note', onNewNoteEvent)
})
</script>

<template>
  <div class="app-shell app-shell-minimal h-screen w-screen overflow-hidden bg-canvas text-ink flex flex-col" data-shell="minimal">
    <div class="skin-ambient" aria-hidden="true"></div>
    <header class="minimal-header shrink-0 grid items-center gap-3 px-4 border-b border-line z-30 select-none" style="height:var(--header-h)">
      <div class="minimal-header-side flex items-center gap-3 min-w-0">
        <button class="lg:hidden w-10 h-10 rounded-ctl inline-flex items-center justify-center text-ink-2 hover:bg-surface-2" aria-label="打开导航" :aria-expanded="drawerOpen" @click="drawerOpen = !drawerOpen"><MenuIcon :size="17" /></button>
        <NuxtLink to="/" class="inline-flex items-center gap-2 shrink-0" aria-label="拾光首页">
          <span class="w-7 h-7 rounded-[8px] bg-accent text-[var(--accent-ink)] inline-flex items-center justify-center text-ds-xs font-bold">拾</span>
          <span class="text-ds-sm font-semibold tracking-wide">拾光</span>
        </NuxtLink>
        <span class="hidden lg:block w-px h-5 bg-line"></span>
        <span class="hidden lg:block text-ds-xs text-ink-3 truncate">专注工作区</span>
      </div>
      <V2OmniBar ref="omni" class="minimal-search w-full" />
      <div class="minimal-header-side flex items-center justify-end gap-1.5 min-w-0">
        <!-- 页面级顶栏动作插槽（与 AppShellV1 #455 同一锚点 id）：详情页在手机端把
             「取消 / 保存 / 目录 / 更多」Teleport 到这里。锚点必须在 A 骨架里真实存在，
             否则 Teleport 找不到目标：既会丢掉整批动作，卸载时还会抛
             TypeError: Cannot read properties of null (reading 'parentNode')。 -->
        <div
          id="shell-header-actions"
          data-header-actions
          class="sm:hidden flex items-center gap-1 shrink-0 empty:hidden"
        ></div>
        <AppStyleMenu class="hidden md:inline-flex" />
        <ImmersiveToggle class="hidden md:inline-flex" />
        <SkinToggle class="hidden xl:inline-flex" />
        <button class="w-9 h-9 rounded-ctl inline-flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-2" :title="isDark ? '切换到亮色' : '切换到暗色'" :aria-label="isDark ? '切换到亮色' : '切换到暗色'" @click="toggleTheme()"><Sun v-if="isDark" :size="16" /><Moon v-else :size="16" /></button>
        <div v-if="canManage" class="relative shrink-0" data-create-menu>
          <button class="h-9 px-2.5 rounded-[8px] inline-flex items-center gap-1.5 bg-accent text-[var(--accent-ink)] text-ds-sm font-semibold" aria-haspopup="menu" :aria-expanded="createMenuOpen" @click.stop="createMenuOpen = !createMenuOpen"><Plus :size="15" /><span class="hidden xl:inline">新建</span><ChevronDown :size="12" /></button>
          <div v-if="createMenuOpen" class="absolute right-0 mt-2 w-44 rounded-card bg-surface border border-line shadow-ds3 p-1 z-50" role="menu">
            <button class="w-full text-left px-2.5 py-2 rounded-ctl text-ds-sm hover:bg-surface-2" role="menuitem" @click="openNewNote">新建笔记</button>
            <button class="w-full text-left px-2.5 py-2 rounded-ctl text-ds-sm hover:bg-surface-2" role="menuitem" @click="createMenuOpen = false; openImportDialog()">导入笔记</button>
          </div>
        </div>
        <div class="relative shrink-0" data-user-menu>
          <button ref="userMenuTrigger" class="minimal-account" :title="accountLabel" aria-label="账户菜单" :aria-haspopup="isNarrow ? 'dialog' : 'menu'" :aria-expanded="userMenuOpen" @click.stop="userMenuOpen ? closeUserMenu() : userMenuOpen = true"><span class="minimal-avatar">{{ accountInitial }}</span><span data-account-label class="hidden xl:block max-w-24 truncate">{{ accountLabel }}</span><ChevronDown :size="12" class="hidden xl:block text-ink-3" /></button>
          <div v-if="userMenuOpen" class="absolute right-0 mt-2 w-52 rounded-card bg-surface border border-line shadow-ds3 p-1 z-50" :role="isNarrow ? 'dialog' : 'menu'" :aria-label="isNarrow ? '账户设置' : undefined">
            <div class="px-2.5 py-2 text-ds-xs text-ink-3 truncate">{{ accountLabel }}</div>
            <button class="w-full text-left px-2.5 py-2 rounded-ctl text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('skin')"><Sparkles :size="14" />主题：{{ skinLabel }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-ctl text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('theme')"><component :is="isDark ? Sun : Moon" :size="14" />{{ isDark ? '切换到亮色' : '切换到暗色' }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-ctl text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('account')"><component :is="canManage ? Settings : KeyRound" :size="14" />{{ canManage ? '管理后台' : '我的密钥' }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-ctl text-ds-sm text-danger hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('logout')"><LogOut :size="14" />退出登录</button>
          </div>
        </div>
      </div>
    </header>

    <div class="flex-1 min-h-0 flex relative">
      <aside class="minimal-rail hidden lg:flex flex-col items-center gap-2 py-4 border-r border-line bg-surface shrink-0">
        <NuxtLink to="/notes" class="minimal-rail-link" title="全部笔记" aria-label="全部笔记"><FileText :size="17" /></NuxtLink>
        <NuxtLink to="/browse" class="minimal-rail-link" title="分类浏览" aria-label="分类浏览"><Compass :size="17" /></NuxtLink>
        <NuxtLink v-if="canManage" to="/admin" class="minimal-rail-link" title="管理后台" aria-label="管理后台"><Settings :size="17" /></NuxtLink>
      </aside>
      <div v-if="isNarrow && drawerOpen" class="fixed inset-0 z-40 bg-black/30" @click="drawerOpen = false"></div>
      <aside class="minimal-tree" :class="[isNarrow ? 'fixed inset-y-0 left-0 z-50 shadow-ds3' : '', drawerOpen ? 'is-open' : '']" :style="{ top: isNarrow ? 'var(--header-h)' : undefined }">
        <ContextSidebar :tree="(tree as any)?.tree || []" :sections="sections" :tag-groups="tagGroups" :stats="stats" :total-notes="totalNotes" :can-manage="canManage" :active-tag="activeTag" :active-dir="activeDir" :current-slug="currentSlug" :tree-pending="treePending" :tree-error="!!treeError" :tags-pending="tagsPending" :sections-pending="sectionsPending" :sections-error="!!sectionsError" @reload-tree="reloadTree" />
      </aside>
      <main ref="scrollEl" data-scroll-root class="minimal-main flex-1 min-w-0 h-full overflow-y-auto">
        <div class="minimal-page-frame"><slot /></div>
      </main>
    </div>

    <ClientOnly>
      <NoteActionSheet />
      <SuggestionReviewDialog :open="suggestReviewOpen" :only-ids="suggestReviewOnlyIds" @update:open="(v: boolean) => suggestReviewOpen = v" @applied="onSuggestApplied" />
      <ImportDialog />
      <AppDialog v-model:open="newNoteOpen" title="新建笔记" size="sm">
        <label class="block"><span class="block text-ds-xs text-ink-3 mb-1.5">笔记标题</span><input v-model="newTitle" data-v2-new-note-input placeholder="如：Rust 所有权模型" class="w-full px-3 py-2 rounded-ctl bg-surface-2 border border-line-strong text-ds-sm text-ink" @keyup.enter="submitNewNote" /></label>
        <template #footer><button class="px-3.5 py-2 rounded-ctl text-ds-sm border border-line text-ink-2" @click="newNoteOpen = false">取消</button><button class="px-3.5 py-2 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] disabled:opacity-45" :disabled="!newTitle.trim() || newSubmitting" @click="submitNewNote">{{ newSubmitting ? '创建中…' : '创建并打开' }}</button></template>
      </AppDialog>
      <ToastHost /><ConfirmHost />
    </ClientOnly>
  </div>
</template>

<style>
.app-shell-minimal { --minimal-radius: 8px; --minimal-motion: 180ms; isolation:isolate; position:relative; }
.minimal-header { grid-template-columns: minmax(160px,1fr) minmax(240px, min(42vw, 560px)) auto; background:var(--surface); }
.minimal-header-side { min-height:0; }
.minimal-account { height:36px; display:inline-flex; align-items:center; gap:8px; padding:3px 8px 3px 3px; border:1px solid var(--line); border-radius:999px; color:var(--ink-2); font-size:12px; transition:background var(--minimal-motion) ease,border-color var(--minimal-motion) ease; }
.minimal-account:hover { background:var(--surface-2); border-color:var(--line-strong); }
.minimal-avatar { width:28px; height:28px; border-radius:50%; display:inline-grid; place-items:center; color:var(--accent-text); background:var(--accent-soft); font-weight:700; }
.minimal-rail { width:56px; }
.minimal-rail-link { width:36px;height:36px;display:grid;place-items:center;border-radius:8px;color:var(--ink-3); }
.minimal-rail-link:hover { color:var(--ink);background:var(--surface-2); }
.rail-mark { font-size:12px;font-weight:700; }
.minimal-tree { width:min(300px,28vw); overflow:hidden; flex:none; transition:width var(--minimal-motion) cubic-bezier(.22,1,.36,1); }
.minimal-tree:not(.is-open) { width:0; }
@media(max-width:767px) { .minimal-tree.is-open { width:min(320px,84vw); } }
.minimal-main { scroll-behavior:smooth; }
.minimal-page-frame { min-height:100%; }
@media (max-width:1100px) { .minimal-header { grid-template-columns:minmax(160px,1fr) minmax(200px, min(34vw, 420px)) auto; } }
@media (max-width:767px) { .minimal-header { grid-template-columns:auto minmax(0,1fr) auto;gap:6px;padding-inline:8px; } .minimal-header-side:first-child { gap:4px; } .minimal-header-side:first-child>a span:last-child { display:none; } .minimal-header-side:last-child { gap:0; } .minimal-header-side:last-child>.app-style-menu, .minimal-header-side:last-child>.skin-toggle { display:none; } }
@media (prefers-reduced-motion:reduce) { .app-shell-minimal *, .app-shell-minimal *::before, .app-shell-minimal *::after { scroll-behavior:auto!important;transition-duration:0.01ms!important;animation-duration:0.01ms!important; } }
</style>
