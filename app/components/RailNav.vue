<script setup lang="ts">
import { Sun, Moon, PanelLeft, LogOut } from 'lucide-vue-next'

// RailNav：60px 图标栏 —— 品牌 / 主导航 / 侧栏开关 / 明暗切换 / 退出
const route = useRoute()
const { isDark, toggleTheme } = useTheme()
const items = useNavItems()

defineProps<{ sidebarOpen: boolean }>()
const emit = defineEmits<{ (e: 'toggle-sidebar'): void; (e: 'logout'): void }>()
</script>

<template>
  <nav
    class="app-rail shrink-0 h-full flex flex-col items-center gap-1 py-3 border-r border-line bg-surface z-40"
    :style="{ width: 'var(--rail-w)' }"
    aria-label="主导航"
  >
    <!-- shrink-0：图标栏是 flex 列，窗口高度偏矮时其余子项会被压缩；品牌图标（最上方）
         必须保持 40px 不参与压缩，否则会被挤成一条线，看起来像「图标消失了」 -->
    <NuxtLink
      to="/"
      class="w-10 h-10 mb-2 shrink-0 rounded-ctl flex items-center justify-center text-accent hover:text-[var(--accent-hover,var(--accent))] transition-colors duration-micro"
      title="拾光 · 数字花园"
      aria-label="拾光 · 返回首页"
    >
      <GardenMark :size="26" />
    </NuxtLink>

    <NuxtLink
      v-for="item in items"
      :key="item.to"
      :to="item.to"
      class="relative w-10 h-10 rounded-ctl flex items-center justify-center transition-colors duration-micro group"
      :class="navItemActive(item, route.path)
        ? 'bg-[var(--accent-soft)] text-accent-text'
        : 'text-ink-3 hover:text-ink hover:bg-surface-3'"
      :aria-current="navItemActive(item, route.path) ? 'page' : undefined"
      :title="item.label"
    >
      <!-- 当前项左侧 3px 指示条 -->
      <span
        v-if="navItemActive(item, route.path)"
        class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-6 rounded-r bg-accent"
      ></span>
      <component :is="item.icon" class="w-[18px] h-[18px]" />
      <span class="pointer-events-none absolute left-12 px-2 py-1 rounded-ctl bg-surface border border-line shadow-ds2 text-xs whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-micro z-50">
        {{ item.label }}
      </span>
    </NuxtLink>

    <div class="flex-1"></div>

    <button
      type="button"
      class="w-10 h-10 rounded-ctl flex items-center justify-center transition-colors duration-micro"
      :class="sidebarOpen ? 'bg-accent-soft text-accent-text' : 'text-ink-3 hover:text-ink hover:bg-surface-3'"
      title="收起 / 展开侧栏（⌘B）"
      :aria-label="sidebarOpen ? '收起目录侧栏' : '展开目录侧栏'"
      :aria-pressed="sidebarOpen"
      @click="emit('toggle-sidebar')"
    >
      <PanelLeft class="w-[18px] h-[18px]" />
    </button>

    <button
      type="button"
      class="w-10 h-10 rounded-ctl flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-3 transition-colors duration-micro"
      :title="isDark ? '切换到亮色' : '切换到暗色'"
      :aria-label="isDark ? '切换到亮色' : '切换到暗色'"
      :aria-pressed="isDark"
      @click="toggleTheme"
    >
      <Sun v-if="isDark" class="w-[18px] h-[18px]" />
      <Moon v-else class="w-[18px] h-[18px]" />
    </button>

    <button
      type="button"
      class="w-10 h-10 mt-1 rounded-ctl flex items-center justify-center text-ink-3 hover:text-danger hover:bg-surface-3 transition-colors duration-micro"
      title="退出登录"
      aria-label="退出登录"
      @click="emit('logout')"
    >
      <LogOut class="w-[17px] h-[17px]" />
    </button>
  </nav>
</template>
