<script setup lang="ts">
import { Plus, Search, ChevronDown, PanelLeft, Settings, KeyRound, LogOut, Sparkles, Sun, Moon, X, Compass } from 'lucide-vue-next'

/**
 * 方案 B（v2-editorial）骨架：**贴边轻量顶栏 + 覆盖式目录抽屉 + 一条阅读轴**。
 *
 * 与 A 的结构差异（不是换色）：
 *   · A 有一根常驻的可折叠目录树（挤压主区）+ 居中命令栏；
 *   · B 的目录是**覆盖层**：展开时浮在正文上方，收起时正文宽度一点不变 ——
 *     阅读轴永远是同一个宽度，不会因为开合目录而重排。
 *   · 顶栏没有常驻搜索输入框，只有一个图标触发器（⌘K 打开浮层）；
 *     静止时顶栏透明、与画布融合，内容滚动后才渐显 1px 底边。
 */
const { isDark, toggleTheme } = useTheme()
const { skin, setSkin } = useSkin()
const { restoreShellScroll } = useAppVersion()
const { me } = useAuth()
const { canManage } = useRoles()
const { createAndOpen } = useCreateNote()
const { tree, treePending, treeError, tagsPending, sectionsPending, sectionsError, reloadTree, totalNotes, sections, tagGroups, stats } = useFacets()
const { open: suggestReviewOpen, onlyIds: suggestReviewOnlyIds } = useSuggestionReview()
const route = useRoute()
const { isNarrow } = useViewport()

const drawerOpen = ref(false)
const searchOpen = ref(false)
const userMenuOpen = ref(false)
const userMenuTrigger = ref<HTMLButtonElement | null>(null)
const omni = ref<{ focus: () => void } | null>(null)
const newNoteOpen = ref(false)
const newTitle = ref('')
const newSubmitting = ref(false)
const scrolled = ref(false)
const mainEl = ref<HTMLElement | null>(null)
/** 详情页写进来的真实更新时间（无值时整块省略 —— 不摆「未记录」占位） */
const docUpdated = useState<string>('shell-doc-updated', () => '')

const skinLabel = computed(() => skin.value === 'aurora' ? '流光' : '经典')
const accountLabel = computed(() => me.value?.label?.trim() || '账户')
const accountInitial = computed(() => [...accountLabel.value][0] || '账')
const currentSlug = computed(() => route.path.startsWith('/notes/') ? decodeURIComponent(route.path.slice('/notes/'.length)) : '')
const isDocRoute = computed(() => Boolean(currentSlug.value))
/** 顶栏左侧：当前分类（目录）与篇名 —— 这是 B 唯一的定位线索 */
const dirLabel = computed(() => {
  const segs = currentSlug.value.split('/').filter(Boolean)
  if (!segs.length) {
    const dir = typeof route.query.dir === 'string' ? route.query.dir : ''
    return dir ? dir.split('/').slice(-2).join(' / ') : '全部笔记'
  }
  return segs.length > 1 ? segs.slice(0, -1).join(' / ') : '根目录'
})
const titleLabel = computed(() => {
  const segs = currentSlug.value.split('/').filter(Boolean)
  if (!segs.length) return typeof route.query.tag === 'string' ? `# ${route.query.tag}` : '全部笔记'
  return segs[segs.length - 1] || ''
})
const updatedLabel = computed(() => {
  const raw = docUpdated.value
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
})

const openNewNote = () => { newTitle.value = ''; newNoteOpen.value = true }
const submitNewNote = async () => {
  const title = newTitle.value.trim()
  if (!title || newSubmitting.value) return
  newSubmitting.value = true
  try { newNoteOpen.value = false; await createAndOpen('', title) }
  finally { newSubmitting.value = false }
}
const openSearch = () => {
  searchOpen.value = true
  nextTick(() => omni.value?.focus())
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
  else if (key === 'logout') void logout()
}
const logout = async () => {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await navigateTo('/login')
}
const onScroll = () => { scrolled.value = (mainEl.value?.scrollTop || 0) > 4 }
const onKeydown = (e: KeyboardEvent) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch() }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); drawerOpen.value = !drawerOpen.value }
  if (e.key === 'Escape') {
    if (searchOpen.value) searchOpen.value = false
    else if (userMenuOpen.value) closeUserMenu(true)
    else drawerOpen.value = false
  }
}
const onDocClick = (e: MouseEvent) => {
  const el = e.target as HTMLElement
  if (!el.closest('[data-user-menu]') && userMenuOpen.value) closeUserMenu()
}
const onNewNoteEvent = () => openNewNote()
const onSuggestApplied = async () => refreshNuxtData(['vault-tree', 'sidebar-tags', 'overview', 'notes-recent'])
onActivated(() => restoreShellScroll('editorial'))
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('click', onDocClick)
  window.addEventListener('garden:new-note', onNewNoteEvent)
  mainEl.value?.addEventListener('scroll', onScroll, { passive: true })
  onScroll()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('click', onDocClick)
  window.removeEventListener('garden:new-note', onNewNoteEvent)
  mainEl.value?.removeEventListener('scroll', onScroll)
})
/** 换篇时顶栏标题跟着换：滚回顶部，底边随之退回透明 */
watch(() => route.fullPath, () => {
  drawerOpen.value = false
  searchOpen.value = false
  if (mainEl.value) mainEl.value.scrollTop = 0
  onScroll()
})
</script>

<template>
  <div class="app-shell app-shell-editorial h-screen w-screen overflow-hidden bg-canvas text-ink flex flex-col" data-shell="editorial" data-editorial-root>
    <div class="skin-ambient" aria-hidden="true"></div>
    <header class="ed-head shrink-0" :class="{ 'is-scrolled': scrolled || drawerOpen }">
      <button type="button" class="ed-icon-btn" data-ed-drawer aria-label="目录" :aria-expanded="drawerOpen" @click="drawerOpen = !drawerOpen"><PanelLeft :size="17" /></button>
      <NuxtLink to="/browse" class="ed-icon-btn" data-ed-browse title="分类" aria-label="分类"><Compass :size="17" /></NuxtLink>
      <div class="ed-head-title">
        <span class="ed-kicker" data-ed-dir>{{ dirLabel }}</span>
        <span class="ed-title" data-ed-title>{{ titleLabel }}</span>
      </div>
      <div class="ed-head-actions">
        <span v-if="updatedLabel" class="ed-updated" data-ed-updated>更新于 {{ updatedLabel }}</span>
        <NuxtLink to="/browse" class="ed-icon-btn inline-flex items-center justify-center" data-ed-browse title="分类索引" aria-label="分类"><Compass :size="16" /></NuxtLink>
        <button type="button" class="ed-icon-btn" data-ed-search title="搜索（⌘K）" aria-label="搜索" @click="openSearch"><Search :size="16" /></button>
        <button v-if="canManage" type="button" class="ed-icon-btn" data-ed-new title="新建笔记" aria-label="新建笔记" @click="openNewNote"><Plus :size="17" /></button>
        <AppStyleMenu class="hidden md:inline-flex" />
        <ImmersiveToggle />
        <SkinToggle class="hidden lg:inline-flex" />
        <button type="button" class="ed-icon-btn" :title="isDark ? '切换到亮色' : '切换到暗色'" :aria-label="isDark ? '切换到亮色' : '切换到暗色'" @click="toggleTheme()"><Sun v-if="isDark" :size="16" /><Moon v-else :size="16" /></button>
        <div class="relative shrink-0" data-user-menu>
          <button ref="userMenuTrigger" class="ed-account" :title="accountLabel" aria-label="账户菜单" :aria-haspopup="isNarrow ? 'dialog' : 'menu'" :aria-expanded="userMenuOpen" @click.stop="userMenuOpen ? closeUserMenu() : userMenuOpen = true">
            <span class="ed-avatar">{{ accountInitial }}</span>
            <span data-account-label class="hidden xl:block max-w-24 truncate">{{ accountLabel }}</span>
            <ChevronDown :size="12" class="hidden xl:block text-ink-3" />
          </button>
          <div v-if="userMenuOpen" class="absolute right-0 mt-2 w-60 rounded-[14px] bg-surface border border-line shadow-ds3 p-1.5 z-50" :role="isNarrow ? 'dialog' : 'menu'" :aria-label="isNarrow ? '账户设置' : undefined">
            <div class="px-2.5 py-2 text-ds-xs text-ink-3 truncate">{{ accountLabel }}</div>
            <button class="w-full text-left px-2.5 py-2 rounded-[8px] text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('account')"><component :is="canManage ? Settings : KeyRound" :size="14" />{{ canManage ? '管理后台' : '我的密钥' }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-[8px] text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('skin')"><Sparkles :size="14" />主题：{{ skinLabel }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-[8px] text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('theme')"><component :is="isDark ? Sun : Moon" :size="14" />{{ isDark ? '切换到亮色' : '切换到暗色' }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-[8px] text-ds-sm text-danger hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('logout')"><LogOut :size="14" />退出登录</button>
          </div>
        </div>
      </div>
    </header>

    <main ref="mainEl" data-scroll-root class="ed-main flex-1 min-h-0 overflow-y-auto">
      <slot />
    </main>

    <!-- 覆盖式目录抽屉：浮在正文之上，收起时不占宽度（A 的树是挤压式的，这是结构差异） -->
    <div v-if="drawerOpen" class="ed-scrim" @click="drawerOpen = false"></div>
    <aside class="ed-drawer" :class="{ 'is-open': drawerOpen }" data-ed-drawer-panel :aria-hidden="!drawerOpen" :inert="!drawerOpen">
      <div class="ed-drawer-head">
        <span class="text-ds-xs font-semibold tracking-wide text-ink-2">目录</span>
        <button type="button" class="ed-icon-btn" aria-label="收起目录" @click="drawerOpen = false"><X :size="16" /></button>
      </div>
      <div class="ed-drawer-body">
        <ContextSidebar :tree="(tree as any)?.tree || []" :sections="sections" :tag-groups="tagGroups" :stats="stats" :total-notes="totalNotes" :can-manage="canManage" :active-tag="typeof route.query.tag === 'string' ? route.query.tag : ''" :active-dir="typeof route.query.dir === 'string' ? route.query.dir : ''" :current-slug="currentSlug" :tree-pending="treePending" :tree-error="!!treeError" :tags-pending="tagsPending" :sections-pending="sectionsPending" :sections-error="!!sectionsError" @reload-tree="reloadTree" />
      </div>
    </aside>

    <!-- 搜索浮层：顶栏没有常驻输入框，⌘K / 放大镜打开 -->
    <div v-if="searchOpen" class="ed-search-layer" @click.self="searchOpen = false">
      <div class="ed-search-card" role="dialog" aria-label="搜索">
        <div class="ed-search-row">
          <V2OmniBar ref="omni" class="w-full" />
          <button type="button" class="ed-icon-btn" aria-label="关闭搜索" @click="searchOpen = false"><X :size="16" /></button>
        </div>
      </div>
    </div>

    <ClientOnly>
      <NoteActionSheet />
      <SuggestionReviewDialog :open="suggestReviewOpen" :only-ids="suggestReviewOnlyIds" @update:open="(v: boolean) => suggestReviewOpen = v" @applied="onSuggestApplied" />
      <ImportDialog />
      <AppDialog v-model:open="newNoteOpen" title="新建笔记" size="sm">
        <label class="block"><span class="block text-ds-xs text-ink-3 mb-1.5">笔记标题</span><input v-model="newTitle" data-ed-new-input placeholder="如：Rust 所有权模型" class="w-full px-3 py-2 rounded-[10px] bg-surface-2 border border-line-strong text-ds-sm text-ink" @keyup.enter="submitNewNote" /></label>
        <template #footer><button class="px-3.5 py-2 rounded-[10px] text-ds-sm border border-line text-ink-2" @click="newNoteOpen = false">取消</button><button class="px-3.5 py-2 rounded-[10px] text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] disabled:opacity-45" :disabled="!newTitle.trim() || newSubmitting" @click="submitNewNote">{{ newSubmitting ? '创建中…' : '创建并打开' }}</button></template>
      </AppDialog>
      <ToastHost /><ConfirmHost />
    </ClientOnly>
  </div>
</template>

<style>
.app-shell-editorial {
  --ed-radius: 14px;
  --ed-radius-sm: 10px;
  --ed-measure: 736px;
  --ed-motion: 200ms;
  --ed-ease: cubic-bezier(.22, 1, .36, 1);
  isolation: isolate;
  position: relative;
}
/* 顶栏静止时与画布同色、无边框；滚动后渐显 1px 细线（B 的「无缝融合」） */
.ed-head {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 54px;
  padding: 0 16px;
  background: transparent;
  border-bottom: 1px solid transparent;
  transition: border-color var(--ed-motion) var(--ed-ease), background var(--ed-motion) var(--ed-ease);
  z-index: 30;
}
.ed-head.is-scrolled {
  border-bottom-color: color-mix(in srgb, var(--line) 80%, transparent);
  background: color-mix(in srgb, var(--canvas) 86%, transparent);
  backdrop-filter: blur(10px);
}
.ed-head-title { min-width: 0; display: grid; gap: 1px; flex: 1; }
.ed-kicker { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed-title { font-size: 13px; font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed-head-actions { display: flex; align-items: center; gap: 2px; flex: none; }
.ed-updated { font-family: var(--font-mono, ui-monospace, monospace); font-size: 10px; color: var(--ink-3); margin-right: 4px; }
.ed-icon-btn { width: 32px; height: 32px; display: inline-grid; place-items: center; border-radius: var(--ed-radius-sm); color: var(--ink-3); background: transparent; transition: background var(--ed-motion) var(--ed-ease), color var(--ed-motion) var(--ed-ease); }
.ed-icon-btn:hover { background: var(--surface-2); color: var(--ink); }
.ed-icon-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.ed-account { height: 34px; display: inline-flex; align-items: center; gap: 8px; padding: 3px 8px 3px 3px; border: 1px solid transparent; border-radius: 999px; color: var(--ink-2); font-size: 12px; transition: background var(--ed-motion) var(--ed-ease), border-color var(--ed-motion) var(--ed-ease); }
.ed-account:hover { background: var(--surface-2); border-color: var(--line); }
.ed-avatar { width: 28px; height: 28px; border-radius: 50%; display: inline-grid; place-items: center; color: var(--accent-text); background: var(--accent-soft); font-weight: 700; }
.ed-main { scroll-behavior: smooth; }
/* 覆盖式抽屉：fixed + transform，正文宽度不受影响 */
.ed-scrim { position: fixed; inset: 0; z-index: 40; background: color-mix(in srgb, var(--ink) 26%, transparent); animation: ed-fade 160ms var(--ed-ease); }
.ed-drawer {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 45;
  width: min(340px, 86vw);
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-right: 1px solid var(--line);
  box-shadow: var(--shadow-3);
  transform: translateX(-102%);
  opacity: 0;
  transition: transform var(--ed-motion) var(--ed-ease), opacity var(--ed-motion) var(--ed-ease);
}
.ed-drawer.is-open { transform: translateX(0); opacity: 1; }
.ed-drawer-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px 6px; }
.ed-drawer-body { flex: 1; min-height: 0; overflow-y: auto; }
.ed-search-layer { position: fixed; inset: 0; z-index: 50; display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; background: color-mix(in srgb, var(--ink) 30%, transparent); animation: ed-fade 160ms var(--ed-ease); }
.ed-search-card { width: min(640px, 92vw); background: var(--surface); border: 1px solid var(--line); border-radius: var(--ed-radius); box-shadow: var(--shadow-3); padding: 8px; }
.ed-search-row { display: flex; align-items: center; gap: 6px; }
@keyframes ed-fade { from { opacity: 0 } to { opacity: 1 } }
@media (max-width: 639px) {
  .ed-head { padding-inline: 8px; gap: 6px; }
  .ed-updated { display: none; }
  .ed-title { font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .ed-head, .ed-drawer, .ed-icon-btn, .ed-account, .ed-main { transition-duration: .01ms !important; scroll-behavior: auto !important; }
  .ed-scrim, .ed-search-layer { animation-duration: .01ms !important; }
}
</style>
