<script setup lang="ts">
import { ChevronDown, KeyRound, LogOut, Menu as MenuIcon, Moon, PanelLeft, Plus, Search, Settings, Sun } from 'lucide-vue-next'

const props = defineProps<{
  sidebarOpen: boolean
  pathLabel: string
  canManage: boolean
  accountLabel: string
  accountInitial: string
}>()

const emit = defineEmits<{
  (e: 'toggle-sidebar'): void
  (e: 'open-search'): void
  (e: 'new-note'): void
  (e: 'new-folder'): void
  (e: 'open-import'): void
  (e: 'logout'): void
}>()

const { isDark, toggleTheme } = useTheme()
const { isImmersive } = useAppVersion()

const createMenuOpen = ref(false)
const userMenuOpen = ref(false)
const userMenuTrigger = ref<HTMLButtonElement | null>(null)

const closeMenus = (restoreUserFocus = false) => {
  createMenuOpen.value = false
  if (userMenuOpen.value) {
    userMenuOpen.value = false
    if (restoreUserFocus) nextTick(() => userMenuTrigger.value?.focus())
  }
}

const onDocClick = (e: MouseEvent) => {
  const target = e.target as HTMLElement | null
  if (!target?.closest('[data-header-menu]')) closeMenus(false)
}
const onDocKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') closeMenus(true)
}

onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onDocKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onDocKey)
})
</script>

<template>
  <header
    class="app-header minimal-header shrink-0 h-[var(--header-h)] border-b border-line px-3 sm:px-4 flex items-center gap-2 sm:gap-3 z-30"
    data-shell-header
  >
    <!-- 左侧：侧栏切换 + 移动端品牌/路径 -->
    <div class="flex items-center gap-2 min-w-0 shrink-0 sm:shrink">
      <button
        type="button"
        class="w-9 h-9 rounded-ctl inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors duration-micro"
        :aria-label="sidebarOpen ? '收起目录侧栏' : '展开目录侧栏'"
        :aria-pressed="sidebarOpen"
        title="切换目录侧栏（⌘B）"
        data-sidebar-toggle
        @click="emit('toggle-sidebar')"
      >
        <MenuIcon class="w-[18px] h-[18px] sm:hidden" />
        <PanelLeft class="w-[18px] h-[18px] hidden sm:block" />
      </button>

      <NuxtLink
        to="/"
        class="inline-flex items-center gap-1.5 text-ink hover:text-accent-text transition-colors duration-micro shrink-0"
        :class="isImmersive ? '' : 'sm:hidden'"
        aria-label="拾光首页"
      >
        <GardenMark :size="22" />
        <span class="font-bold text-ds-sm tracking-tight">拾光</span>
      </NuxtLink>

      <span
        v-if="pathLabel"
        class="hidden md:inline-block text-ds-xs font-mono text-ink-3 truncate max-w-[260px] lg:max-w-[360px]"
        :title="pathLabel"
      >{{ pathLabel }}</span>
    </div>

    <!-- 中间：统一检索触发器 -->
    <div class="flex-1 min-w-0 flex justify-center">
      <button
        type="button"
        class="w-full max-w-[460px] h-9 px-3 rounded-pill border border-line bg-surface-2 hover:border-line-strong text-ink-3 hover:text-ink-2 flex items-center gap-2 transition-colors duration-micro text-left"
        aria-label="打开全站搜索与命令面板"
        data-search-trigger
        @click="emit('open-search')"
      >
        <Search :size="15" class="shrink-0" />
        <span class="flex-1 text-ds-xs sm:text-ds-sm truncate">搜索笔记、正文、语义或命令…</span>
        <kbd class="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-xs border border-line bg-surface text-2xs font-mono text-ink-3 shrink-0">⌘K</kbd>
      </button>
    </div>

    <!-- 右侧：手机端页内动作插槽 + 沉浸 + 外观 + 明暗 + 新建 + 账户 -->
    <div class="flex items-center gap-1.5 shrink-0">
      <div
        id="shell-header-actions"
        data-header-actions
        class="sm:hidden flex items-center gap-1 shrink-0 empty:hidden"
      ></div>

      <ImmersiveToggle class="hidden md:inline-flex" />
      <AppearancePopover />

      <button
        type="button"
        class="hidden sm:inline-flex w-9 h-9 rounded-ctl items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors duration-micro"
        :title="isDark ? '切换到亮色' : '切换到暗色'"
        :aria-label="isDark ? '切换到亮色' : '切换到暗色'"
        :aria-pressed="isDark"
        @click="toggleTheme()"
      >
        <Sun v-if="isDark" :size="16" />
        <Moon v-else :size="16" />
      </button>

      <!-- 新建菜单（仅管理员） -->
      <div v-if="canManage" class="hidden sm:block relative shrink-0" data-header-menu data-create-menu>
        <button
          type="button"
          class="h-9 px-3 rounded-ctl inline-flex items-center gap-1.5 bg-accent text-[var(--accent-ink)] text-ds-sm font-semibold hover:opacity-90 transition-opacity duration-micro"
          aria-haspopup="menu"
          :aria-expanded="createMenuOpen"
          @click.stop="createMenuOpen = !createMenuOpen; userMenuOpen = false"
        >
          <Plus :size="15" />
          <span class="hidden lg:inline">新建</span>
          <ChevronDown :size="12" />
        </button>
        <div
          v-if="createMenuOpen"
          class="absolute right-0 mt-2 w-44 rounded-card bg-surface border border-line shadow-ds3 p-1 z-50"
          role="menu"
        >
          <CreateMenuItems
            @note="createMenuOpen = false; emit('new-note')"
            @folder="createMenuOpen = false; emit('new-folder')"
            @import="createMenuOpen = false; emit('open-import')"
          />
        </div>
      </div>

      <!-- 账户菜单 -->
      <div class="relative shrink-0" data-header-menu data-user-menu>
        <button
          ref="userMenuTrigger"
          type="button"
          class="h-9 pl-1.5 pr-2 rounded-pill border border-line bg-surface-2 hover:border-line-strong inline-flex items-center gap-1.5 text-ink-2 hover:text-ink transition-colors duration-micro"
          :title="accountLabel"
          aria-label="账户菜单"
          aria-haspopup="menu"
          :aria-expanded="userMenuOpen"
          @click.stop="userMenuOpen = !userMenuOpen; createMenuOpen = false"
        >
          <span class="w-6 h-6 rounded-full bg-accent-soft text-accent-text text-ds-xs font-bold inline-flex items-center justify-center shrink-0">
            {{ accountInitial }}
          </span>
          <span data-account-label class="hidden xl:inline text-ds-xs font-medium max-w-24 truncate">{{ accountLabel }}</span>
          <ChevronDown :size="12" class="hidden xl:inline text-ink-3" />
        </button>

        <div
          v-if="userMenuOpen"
          class="absolute right-0 mt-2 w-48 rounded-card bg-surface border border-line shadow-ds3 p-1 z-50"
          role="menu"
        >
          <div class="px-2.5 py-2 text-ds-xs text-ink-3 truncate border-b border-line mb-1">{{ accountLabel }}</div>
          <NuxtLink
            to="/admin"
            role="menuitem"
            class="w-full px-2.5 py-2 rounded-ctl text-ds-sm text-ink-2 hover:text-ink hover:bg-surface-2 flex items-center gap-2"
            @click="userMenuOpen = false"
          >
            <component :is="canManage ? Settings : KeyRound" :size="14" />
            {{ canManage ? '管理后台' : '我的密钥' }}
          </NuxtLink>
          <button
            type="button"
            role="menuitem"
            class="w-full text-left px-2.5 py-2 rounded-ctl text-ds-sm text-danger hover:bg-surface-2 flex items-center gap-2"
            @click="userMenuOpen = false; emit('logout')"
          >
            <LogOut :size="14" />退出登录
          </button>
        </div>
      </div>
    </div>
  </header>
</template>
