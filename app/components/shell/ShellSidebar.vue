<script setup lang="ts">
import { X } from 'lucide-vue-next'

const props = defineProps<{
  open: boolean
  isNarrow: boolean
  tree: any[]
  sections: any[]
  tagGroups: any[]
  stats: any
  totalNotes: number
  canManage: boolean
  activeTag: string
  activeDir: string
  currentSlug: string
  treePending: boolean
  treeError: boolean
  tagsPending: boolean
  sectionsPending: boolean
  sectionsError: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'reload-tree'): void
  (e: 'new-note', dir?: string): void
  (e: 'new-folder', dir?: string): void
  (e: 'import'): void
}>()
</script>

<template>
  <!-- 窄屏抽屉遮罩 -->
  <Transition
    enter-active-class="transition-opacity duration-base ease-dawn"
    enter-from-class="opacity-0"
    leave-active-class="transition-opacity duration-micro ease-dawn"
    leave-to-class="opacity-0"
  >
    <div
      v-if="isNarrow && open"
      class="fixed inset-0 z-40 bg-[color-mix(in_srgb,var(--ink)_40%,transparent)]"
      aria-hidden="true"
      @click="emit('close')"
    />
  </Transition>

  <!-- 桌面侧栏 / 窄屏滑出抽屉：外层做宽/位移+透明过渡，内层定宽防止展开收起期间文字换行抖动 -->
  <aside
    class="shell-sidebar shrink-0 border-r border-line bg-surface flex flex-col overflow-hidden transition-[width,transform,opacity] duration-drawer ease-dawn"
    :class="isNarrow
      ? ['fixed inset-y-0 left-0 z-50 w-[min(320px,86vw)] shadow-ds3', open ? 'translate-x-0 opacity-100' : '-translate-x-full opacity-0 pointer-events-none']
      : [open ? 'w-[268px] lg:w-[280px] opacity-100' : 'w-0 opacity-0 border-r-0 pointer-events-none']"
    :inert="!open"
    aria-label="知识库导航侧栏"
    data-shell-sidebar
  >
    <div class="h-full flex flex-col shrink-0" :class="isNarrow ? 'w-full' : 'w-[268px] lg:w-[280px]'">
      <div v-if="isNarrow" class="h-12 px-4 border-b border-line flex items-center justify-between shrink-0">
        <span class="text-ds-sm font-semibold text-ink">目录与索引</span>
        <button
          type="button"
          class="tap-44 w-9 h-9 rounded-ctl inline-flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-2"
          aria-label="关闭侧栏"
          @click="emit('close')"
        >
          <X :size="16" />
        </button>
      </div>

      <div class="flex-1 min-h-0 flex flex-col">
        <ContextSidebar
          :tree="tree"
          :sections="sections"
          :tag-groups="tagGroups"
          :stats="stats"
          :total-notes="totalNotes"
          :can-manage="canManage"
          :active-tag="activeTag"
          :active-dir="activeDir"
          :current-slug="currentSlug"
          :tree-pending="treePending"
          :tree-error="treeError"
          :tags-pending="tagsPending"
          :sections-pending="sectionsPending"
          :sections-error="sectionsError"
          @reload-tree="emit('reload-tree')"
          @new-note="(d?: string) => emit('new-note', d)"
          @new-folder="(d?: string) => emit('new-folder', d)"
          @import="emit('import')"
        />
      </div>
    </div>
  </aside>
</template>
