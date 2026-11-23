<script setup lang="ts">
import { Plus, Search, ChevronDown, Settings, KeyRound, LogOut, Sparkles, Sun, Moon, PanelLeft, Rows3, Rows4, ArrowLeft, Loader2, Tag, X } from 'lucide-vue-next'

/**
 * 方案 C（v2-workbench）骨架：**左目录 / 中结果列表 / 右详情** 的三栏工作台。
 *
 * 与 Classic 的区别：Classic 是「图标栏 + 大树 + 正文 + 双右栏」，正文与目录常驻并排；
 * C 是「三块等重要的是同一层的栏」：目录在最左、结果列表在中、详情预览在右，
 * 中栏的选中行决定右栏 —— 单击即预览、↑/↓（或 j/k）连续切篇。
 *
 * 与 A/B 的区别：列表**由骨架持有**（不是页面），因此换篇时中栏不重挂、不丢滚动位置，
 * 这正是「连续阅览」能成立的前提。
 *
 * 窄屏（<1024）不硬塞三栏：左栏收进抽屉，中栏与右栏变成「列表 → 详情」两级导航，
 * 详情页顶部落一个「返回列表」。
 */
const { isDark, toggleTheme } = useTheme()
const { skin, setSkin } = useSkin()
const { restoreShellScroll } = useAppVersion()
const { me } = useAuth()
const { canManage } = useRoles()
const { createAndOpen } = useCreateNote()
const { tree, treePending, reloadTree, totalNotes, sections, tagGroups, stats } = useFacets()
const { open: suggestReviewOpen, onlyIds: suggestReviewOnlyIds } = useSuggestionReview()
const route = useRoute()
const { isNarrow } = useViewport()

/** 中栏列表：骨架持有，跨路由存活（换篇不重挂） */
const { list, firstLoad, refreshing, reload, q, tag, dir, sort } = useNoteList({ pageSize: 60 })
/** 中栏点「清除标签」：query 是唯一真相（useNoteList 的筛选全是 route.query 的只读投影） */
const clearTag = () => { const next = { ...route.query } as Record<string, any>; delete next.tag; delete next.page; void navigateTo({ path: route.path, query: next }) }

const treeOpen = ref(true)
const treeDrawer = ref(false)
const userMenuOpen = ref(false)
const userMenuTrigger = ref<HTMLButtonElement | null>(null)
const searchOpen = ref(false)
const omni = ref<{ focus: () => void } | null>(null)
const newNoteOpen = ref(false)
const newTitle = ref('')
const newSubmitting = ref(false)
const midEl = ref<HTMLElement | null>(null)
const cursor = ref(-1)
/** 密度只作用于 C，写在 C 自己的键上（不影响其他风格） */
const density = ref<'compact' | 'cozy'>('compact')

const accountLabel = computed(() => me.value?.label?.trim() || '账户')
const accountInitial = computed(() => [...accountLabel.value][0] || '账')
const items = computed<any[]>(() => list.value?.notes || [])
const total = computed(() => list.value?.total ?? items.value.length)
const currentSlug = computed(() => route.path.startsWith('/notes/') ? decodeURIComponent(route.path.slice('/notes/'.length)) : '')
const onDetail = computed(() => Boolean(currentSlug.value))
/** 顶栏左侧路径：详情页取目录段，列表页取筛选 */
const pathLabel = computed(() => {
  if (currentSlug.value) {
    const segs = currentSlug.value.split('/').filter(Boolean)
    return segs.length > 1 ? segs.slice(0, -1).join(' / ') : '根目录'
  }
  return dir.value || tag.value || '全部笔记'
})
const noteHref = (slug: string) => `/notes/${slug.split('/').map(encodeURIComponent).join('/')}`
const rowActive = (slug: string) => slug === currentSlug.value
const minsOf = (row: any) => row?.readingTime || Math.max(1, Math.round(Number(row?.content?.length || 0) / 400))
const dateText = (row: any) => {
  const raw = row?.updatedAt
  if (!raw) return ''
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

const openNewNote = () => { newTitle.value = ''; newNoteOpen.value = true }
const submitNewNote = async () => {
  const title = newTitle.value.trim()
  if (!title || newSubmitting.value) return
  newSubmitting.value = true
  try { newNoteOpen.value = false; await createAndOpen('', title) }
  finally { newSubmitting.value = false }
}
const openSearch = () => { searchOpen.value = true; nextTick(() => omni.value?.focus()) }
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
const backToList = () => { cursor.value = -1; void navigateTo('/notes') }
/** 左栏在窄屏是抽屉：点开时同时置抽屉标记，宽屏只切宽度 */
const toggleTree = () => {
  treeOpen.value = !treeOpen.value
  treeDrawer.value = treeOpen.value && typeof window !== 'undefined' && window.innerWidth < 1024
}

/** 选中行滚进中栏视口（只动中栏自己的滚动容器，不碰 body） */
const keepActiveVisible = () => {
  nextTick(() => {
    const box = midEl.value
    if (!box || !currentSlug.value) return
    const el = box.querySelector<HTMLElement>('[data-wb-active="1"]')
    if (!el) return
    const top = el.offsetTop
    const bottom = top + el.offsetHeight
    if (top < box.scrollTop) box.scrollTop = top - 6
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 6
  })
}

/** ↑/↓（j/k）连续阅览：移动即预览，靠路由切换把右栏换成下一篇 */
const step = (delta: number) => {
  if (!items.value.length) return
  const idx = items.value.findIndex(r => r.slug === currentSlug.value)
  const next = Math.min(items.value.length - 1, Math.max(0, (idx < 0 ? 0 : idx) + delta))
  const row = items.value[next]
  if (!row) return
  cursor.value = next
  if (row.slug !== currentSlug.value) void navigateTo(noteHref(row.slug))
}

const onKeydown = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleTree(); return }
  if (e.key === 'Escape') {
    if (searchOpen.value) { searchOpen.value = false; return }
    if (userMenuOpen.value) { closeUserMenu(true); return }
    if (treeDrawer.value) { treeDrawer.value = false; return }
  }
  if (typing || !canManage.value) return
  if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); step(1) }
  else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
  else if (e.key === 'Enter' && currentSlug.value) { e.preventDefault(); if (items.value.some(r => r.slug === currentSlug.value)) void navigateTo(noteHref(currentSlug.value)) }
}
const onDocClick = (e: MouseEvent) => {
  const el = e.target as HTMLElement
  if (!el.closest('[data-user-menu]') && userMenuOpen.value) closeUserMenu()
}
const onNewNoteEvent = () => openNewNote()
const onSuggestApplied = async () => refreshNuxtData(['vault-tree', 'sidebar-tags', 'overview', 'notes-recent'])

onMounted(() => {
  const saved = localStorage.getItem('garden-wb-density')
  if (saved === 'cozy' || saved === 'compact') density.value = saved
  if (window.matchMedia('(max-width: 1023px)').matches) treeOpen.value = false
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('click', onDocClick)
  window.addEventListener('garden:new-note', onNewNoteEvent)
  void reload()
  keepActiveVisible()
})
onActivated(() => { restoreShellScroll('workbench'); keepActiveVisible() })
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('click', onDocClick)
  window.removeEventListener('garden:new-note', onNewNoteEvent)
})
watch(currentSlug, () => keepActiveVisible())
watch(density, (v) => { localStorage.setItem('garden-wb-density', v) })
/** 一旦换了筛选（目录/标签/检索），中栏回到列表，避免右栏停在一篇已不在结果里的笔记 */
watch([q, tag, dir, sort], () => { void reload() })
</script>

<template>
  <div class="app-shell app-shell-workbench h-screen w-screen overflow-hidden bg-canvas text-ink flex flex-col" data-shell="workbench" data-workbench-root :data-density="density">
    <div class="skin-ambient" aria-hidden="true"></div>

    <!-- 全宽紧凑工具栏：左固定路径 + 紧凑检索；右固定 新建 / 密度 / 外观 / 头像 -->
    <header class="wb-bar shrink-0">
      <button type="button" class="wb-icon-btn wb-tree-toggle" :aria-expanded="treeOpen" aria-label="目录" @click="toggleTree">
        <PanelLeft :size="16" />
      </button>
      <span class="wb-path" data-wb-path :title="pathLabel">{{ pathLabel }}</span>
      <button type="button" class="wb-search" data-wb-search @click="openSearch">
        <Search :size="14" />
        <span class="wb-search-label">检索</span>
        <kbd class="wb-kbd">⌘K</kbd>
      </button>
      <div class="wb-bar-actions">
        <button v-if="canManage" type="button" class="wb-icon-btn" data-wb-new title="新建笔记" aria-label="新建笔记" @click="openNewNote"><Plus :size="16" /></button>
        <button type="button" class="wb-icon-btn" data-wb-density title="切换密度" :aria-label="density === 'compact' ? '切到舒展' : '切到紧凑'" @click="density = density === 'compact' ? 'cozy' : 'compact'">
          <Rows4 v-if="density === 'compact'" :size="16" /><Rows3 v-else :size="16" />
        </button>
        <SkinToggle class="hidden xl:inline-flex" />
        <button type="button" class="wb-icon-btn" :title="isDark ? '切换到亮色' : '切换到暗色'" :aria-label="isDark ? '切换到亮色' : '切换到暗色'" @click="toggleTheme()"><Sun v-if="isDark" :size="16" /><Moon v-else :size="16" /></button>
        <div class="relative shrink-0" data-user-menu>
          <button ref="userMenuTrigger" class="wb-account" :title="accountLabel" aria-label="账户菜单" :aria-haspopup="isNarrow ? 'dialog' : 'menu'" :aria-expanded="userMenuOpen" @click.stop="userMenuOpen ? closeUserMenu() : userMenuOpen = true">
            <span class="wb-avatar">{{ accountInitial }}</span>
            <span data-account-label class="hidden xl:block max-w-20 truncate">{{ accountLabel }}</span>
            <ChevronDown :size="11" class="hidden xl:block text-ink-3" />
          </button>
          <div v-if="userMenuOpen" class="absolute right-0 mt-2 w-60 rounded-[10px] bg-surface border border-line shadow-ds3 p-1.5 z-50" :role="isNarrow ? 'dialog' : 'menu'" :aria-label="isNarrow ? '账户设置' : undefined">
            <div class="px-2.5 py-2 text-ds-xs text-ink-3 truncate">{{ accountLabel }}</div>
            <div class="px-1.5 py-1.5"><AppStyleSelector /></div>
            <button class="w-full text-left px-2.5 py-2 rounded-[6px] text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('account')"><component :is="canManage ? Settings : KeyRound" :size="14" />{{ canManage ? '管理后台' : '我的密钥' }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-[6px] text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('skin')"><Sparkles :size="14" />主题：{{ skin === 'aurora' ? '流光' : '经典' }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-[6px] text-ds-sm hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('theme')"><component :is="isDark ? Sun : Moon" :size="14" />{{ isDark ? '切换到亮色' : '切换到暗色' }}</button>
            <button class="w-full text-left px-2.5 py-2 rounded-[6px] text-ds-sm text-danger hover:bg-surface-2 flex items-center gap-2" :role="isNarrow ? undefined : 'menuitem'" @click="onUserSelect('logout')"><LogOut :size="14" />退出登录</button>
          </div>
        </div>
      </div>
    </header>

    <div class="wb-body flex-1 min-h-0 flex">
      <!-- 左栏：目录 / 标签树 -->
      <div v-if="treeDrawer" class="wb-scrim" @click="treeDrawer = false"></div>
      <aside class="wb-tree" :class="{ 'is-open': treeOpen, 'is-drawer': treeDrawer }" data-wb-tree>
        <div class="wb-tree-head">
          <span class="text-ds-xs font-semibold tracking-wide text-ink-2">库</span>
          <span class="text-2xs text-ink-3">{{ totalNotes }} 篇</span>
        </div>
        <div class="wb-tree-body">
          <ContextSidebar :tree="(tree as any)?.tree || []" :sections="sections" :tag-groups="tagGroups" :stats="stats" :total-notes="totalNotes" :can-manage="canManage" :active-tag="tag" :active-dir="dir" :current-slug="currentSlug" :tree-pending="treePending" @reload-tree="reloadTree" />
        </div>
      </aside>

      <!-- 中栏：紧凑结果列表（选中行左侧细指示条） -->
      <section class="wb-mid" :class="{ 'is-hidden-narrow': onDetail && isNarrow }" data-wb-mid>
        <div class="wb-mid-head">
          <span class="wb-mid-title">{{ dir || '全部笔记' }}</span>
          <span class="wb-mid-count">{{ items.length }} / {{ total }}</span>
          <button type="button" class="wb-icon-btn wb-mid-refresh" title="刷新" aria-label="刷新" :disabled="refreshing" @click="reload()"><Loader2 v-if="refreshing" :size="13" class="wb-spin" /><span v-else class="text-2xs">刷新</span></button>
        </div>
        <div v-if="tag" class="wb-mid-filter"><Tag :size="11" />#{{ tag }}<button type="button" aria-label="清除标签" @click="clearTag()"><X :size="11" /></button></div>
        <div ref="midEl" class="wb-mid-scroll" data-wb-scroll>
          <div v-if="firstLoad" class="wb-mid-loading"><Loader2 :size="14" class="wb-spin" /></div>
          <ul v-else-if="items.length" class="wb-rows">
            <li v-for="row in items" :key="row.slug">
              <a
                :href="noteHref(row.slug)"
                class="wb-row"
                :class="{ 'is-active': rowActive(row.slug) }"
                :data-wb-row="row.slug"
                :data-wb-active="rowActive(row.slug) ? '1' : '0'"
              >
                <span class="wb-row-indicator" aria-hidden="true"></span>
                <span class="wb-row-main">
                  <span class="wb-row-title">{{ row.title }}</span>
                  <span v-if="density === 'cozy' && row.summary" class="wb-row-summary">{{ row.summary }}</span>
                </span>
                <span class="wb-row-meta">
                  <span v-if="row.maturity" class="wb-row-badge">{{ row.maturity }}</span>
                  <span class="wb-row-date">{{ dateText(row) }}</span>
                </span>
              </a>
            </li>
          </ul>
          <p v-else class="wb-mid-empty">没有匹配的笔记</p>
        </div>
        <div class="wb-mid-foot">↑ ↓ / j k 连续阅览 · 单击预览</div>
      </section>

      <!-- 右栏：实时详情 / 编辑（页面内容） -->
      <main data-scroll-root class="wb-right flex-1 min-w-0 h-full overflow-y-auto">
        <div v-if="onDetail && isNarrow" class="wb-back">
          <button type="button" class="wb-back-btn" data-wb-back @click="backToList"><ArrowLeft :size="15" />返回列表</button>
        </div>
        <slot />
      </main>
    </div>

    <div v-if="searchOpen" class="wb-search-layer" @click.self="searchOpen = false">
      <div class="wb-search-card" role="dialog" aria-label="搜索">
        <div class="wb-search-row">
          <V2OmniBar ref="omni" class="w-full" />
          <button type="button" class="wb-icon-btn" aria-label="关闭搜索" @click="searchOpen = false"><X :size="15" /></button>
        </div>
      </div>
    </div>

    <ClientOnly>
      <NoteActionSheet />
      <SuggestionReviewDialog :open="suggestReviewOpen" :only-ids="suggestReviewOnlyIds" @update:open="(v: boolean) => suggestReviewOpen = v" @applied="onSuggestApplied" />
      <ImportDialog />
      <AppDialog v-model:open="newNoteOpen" title="新建笔记" size="sm">
        <label class="block"><span class="block text-ds-xs text-ink-3 mb-1.5">笔记标题</span><input v-model="newTitle" placeholder="如：Rust 所有权模型" class="w-full px-3 py-2 rounded-[6px] bg-surface-2 border border-line-strong text-ds-sm text-ink" @keyup.enter="submitNewNote" /></label>
        <template #footer><button class="px-3.5 py-2 rounded-[6px] text-ds-sm border border-line text-ink-2" @click="newNoteOpen = false">取消</button><button class="px-3.5 py-2 rounded-[6px] text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] disabled:opacity-45" :disabled="!newTitle.trim() || newSubmitting" @click="submitNewNote">{{ newSubmitting ? '创建中…' : '创建并打开' }}</button></template>
      </AppDialog>
      <ToastHost /><ConfirmHost />
    </ClientOnly>
  </div>
</template>

<style>
/* C 的令牌：4px / 8px 网格、6px 控件圆角、120–180ms 缓动 */
.app-shell-workbench {
  --wb-grid: 4px;
  --wb-radius: 6px;
  --wb-motion: 160ms;
  --wb-ease: cubic-bezier(.22, 1, .36, 1);
  --wb-tree-w: 248px;
  --wb-mid-w: 316px;
  --wb-row-h: 34px;
  isolation: isolate;
  position: relative;
}
[data-workbench-root][data-density='cozy'] { --wb-row-h: 52px; }

.wb-bar { display: flex; align-items: center; gap: 8px; height: 46px; padding: 0 10px; border-bottom: 1px solid var(--line); background: color-mix(in srgb, var(--canvas) 92%, transparent); }
.wb-path { font-family: var(--font-mono, ui-monospace, monospace); font-size: 11px; color: var(--ink-3); max-width: 22ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-search { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border-radius: var(--wb-radius); border: 1px solid var(--line); background: var(--surface-2); color: var(--ink-3); font-size: 12px; transition: border-color var(--wb-motion) var(--wb-ease), color var(--wb-motion) var(--wb-ease); }
.wb-search:hover { border-color: var(--line-strong); color: var(--ink-2); }
.wb-search-label { min-width: 4ch; text-align: left; }
.wb-kbd { font-family: var(--font-mono, monospace); font-size: 10px; padding: 0 4px; border-radius: 3px; border: 1px solid var(--line); color: var(--ink-3); }
.wb-bar-actions { margin-left: auto; display: flex; align-items: center; gap: 2px; }
.wb-icon-btn { width: 28px; height: 28px; display: inline-grid; place-items: center; border-radius: var(--wb-radius); color: var(--ink-3); background: transparent; transition: background var(--wb-motion) var(--wb-ease), color var(--wb-motion) var(--wb-ease); }
.wb-icon-btn:hover { background: var(--surface-2); color: var(--ink); }
.wb-icon-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.wb-account { height: 30px; display: inline-flex; align-items: center; gap: 6px; padding: 2px 6px 2px 2px; border-radius: 999px; border: 1px solid transparent; color: var(--ink-2); font-size: 11px; }
.wb-account:hover { background: var(--surface-2); border-color: var(--line); }
.wb-avatar { width: 24px; height: 24px; border-radius: 50%; display: inline-grid; place-items: center; background: var(--accent-soft); color: var(--accent-text); font-weight: 700; font-size: 11px; }

/* 三栏：左固定 248 / 中固定 316 / 右自适应 */
.wb-tree { width: 0; flex: none; overflow: hidden; border-right: 1px solid transparent; transition: width var(--wb-motion) var(--wb-ease); display: flex; flex-direction: column; }
.wb-tree.is-open { width: var(--wb-tree-w); border-right-color: var(--line); }
.wb-tree-head { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px 4px; }
.wb-tree-body { flex: 1; min-height: 0; overflow-y: auto; }

.wb-mid { width: var(--wb-mid-w); flex: none; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--line); background: color-mix(in srgb, var(--surface) 45%, transparent); }
.wb-mid-head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent); }
.wb-mid-title { font-size: 12px; font-weight: 600; color: var(--ink-2); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-mid-count { font-size: 10px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.wb-mid-refresh { margin-left: auto; width: auto; min-width: 28px; padding: 0 4px; }
.wb-mid-filter { display: flex; align-items: center; gap: 4px; padding: 4px 10px; font-size: 11px; color: var(--ink-3); border-bottom: 1px solid var(--line); }
.wb-mid-scroll { flex: 1; min-height: 0; overflow-y: auto; }
.wb-mid-foot { padding: 6px 10px; font-size: 10px; color: var(--ink-3); border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent); }
.wb-mid-loading { display: grid; place-items: center; padding: 24px 0; color: var(--ink-3); }
.wb-mid-empty { padding: 20px 12px; font-size: 12px; color: var(--ink-3); text-align: center; }
.wb-rows { display: grid; gap: 0; }
.wb-row { position: relative; display: flex; align-items: center; gap: 8px; min-height: var(--wb-row-h); padding: 0 10px 0 12px; border-bottom: 1px solid color-mix(in srgb, var(--line) 45%, transparent); transition: background var(--wb-motion) var(--wb-ease); }
.wb-row:hover { background: var(--surface-2); }
.wb-row.is-active { background: color-mix(in srgb, var(--accent-soft) 70%, transparent); }
.wb-row-indicator { position: absolute; left: 0; top: 4px; bottom: 4px; width: 2px; border-radius: 2px; background: transparent; transition: background var(--wb-motion) var(--wb-ease); }
.wb-row.is-active .wb-row-indicator { background: var(--accent); }
.wb-row-main { min-width: 0; flex: 1; display: grid; }
.wb-row-title { font-size: 12.5px; font-weight: 500; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-row-summary { font-size: 11px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-row-meta { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.wb-row-badge { font-size: 9px; padding: 0 4px; border-radius: 3px; background: var(--surface-2); color: var(--ink-3); }
.wb-row-date { font-size: 10px; color: var(--ink-3); font-variant-numeric: tabular-nums; }

.wb-right { background: var(--canvas); }
.wb-back { position: sticky; top: 0; z-index: 12; padding: 6px 10px; background: color-mix(in srgb, var(--canvas) 92%, transparent); backdrop-filter: blur(8px); border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent); }
.wb-back-btn { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border-radius: var(--wb-radius); font-size: 12px; color: var(--ink-2); }
.wb-back-btn:hover { background: var(--surface-2); color: var(--ink); }
.wb-scrim { position: fixed; inset: 0; z-index: 40; background: color-mix(in srgb, var(--ink) 26%, transparent); }
.wb-search-layer { position: fixed; inset: 0; z-index: 50; display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; background: color-mix(in srgb, var(--ink) 30%, transparent); }
.wb-search-card { width: min(640px, 92vw); background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 8px; box-shadow: var(--shadow-ds3, 0 18px 48px rgba(0,0,0,.2)); }
.wb-search-row { display: flex; align-items: center; gap: 6px; }
.wb-spin { animation: wb-spin 900ms linear infinite; }
/* 列表页（/notes）在 C 下的右栏：中栏已有列表，右栏只放一句待选提示，不重复渲染列表 */
.wb-page-hint { display: grid; place-items: center; min-height: 60vh; padding: 40px 16px; }
.wb-page-hint-inner { text-align: center; max-width: 34ch; }
.wb-page-hint-title { font-size: 13px; font-weight: 600; color: var(--ink-2); }
.wb-page-hint-sub { margin-top: 6px; font-size: 11.5px; line-height: 1.7; color: var(--ink-3); }
@keyframes wb-spin { to { transform: rotate(360deg) } }

/* 窄屏：不硬塞三栏 —— 中栏占满，进详情时中栏让位，右栏带「返回列表」 */
@media (max-width: 1023px) {
  .app-shell-workbench { --wb-mid-w: 100%; }
  .wb-tree { position: fixed; top: 46px; bottom: 0; left: 0; z-index: 45; width: min(300px, 84vw); background: var(--surface); border-right: 1px solid var(--line); box-shadow: var(--shadow-ds3, 0 18px 48px rgba(0,0,0,.18)); transform: translateX(-102%); transition: transform var(--wb-motion) var(--wb-ease); }
  .wb-tree.is-open, .wb-tree.is-drawer { transform: translateX(0); }
  .wb-mid.is-hidden-narrow { display: none; }
  .wb-path { max-width: 14ch; }
  .wb-search-label, .wb-kbd { display: none; }
  .wb-search { width: 28px; justify-content: center; padding: 0; }
  .wb-mid-foot { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .wb-tree, .wb-row, .wb-row-indicator, .wb-icon-btn { transition-duration: .01ms !important; }
  .wb-spin { animation-duration: .01ms !important; }
}
</style>
