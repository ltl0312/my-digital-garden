<script setup lang="ts">
import { ListTree, Pencil, MoreHorizontal, Save, X } from 'lucide-vue-next'

/**
 * 方案 A（v2-minimal）的详情壳：**单一居中阅读列**。
 *
 * 与 Classic 的结构差异（不是换色）：
 *   · Classic 是 `1fr + 236px` 的 grid：正文与目录并排常驻，<1280 时目录消失；
 *   · A 只有一列 —— 阅读与编辑**同宽同轴**（720px），目录与属性降级为按需抽屉，
 *     所以正文永远居中，不会因为右侧栏是否出现而左移右移。
 *
 * 这个组件自己不持有任何编辑状态：状态在 `useNoteEditor`，正文渲染在 `NoteSurface`，
 * 抽屉与对话框在页面（A/B/C 共用）。这里只决定「这些东西摆在哪」。
 */
const props = withDefaults(defineProps<{
  note: any
  error?: any
  editing?: boolean
  draftRestored?: boolean
  saveStatus?: string
  savedAt?: string
  loadingNext?: boolean
  busy?: boolean
  canManage?: boolean
  /** 更多操作条目（与 Classic 共用同一份 menuItems） */
  menuItems?: { key: string; label: string; icon?: any; danger?: boolean; disabled?: boolean; reason?: string }[]
  backlinks?: number
}>(), { menuItems: () => [] })

const draft = defineModel<string>('draft', { required: true })
const emit = defineEmits<{
  (e: 'edit'): void
  (e: 'cancel'): void
  (e: 'save'): void
  (e: 'retry-save'): void
  (e: 'retry-load'): void
  (e: 'discard-restored'): void
  (e: 'outline'): void
  (e: 'select', key: string): void
}>()

const menuOpen = ref(false)
const onSelect = (key: string) => { menuOpen.value = false; emit('select', key) }
/** 顶栏路径：只取目录段（最后一段就是篇名，标题已经在正文里了） */
const pathLabel = computed(() => {
  const slug = String(props.note?.slug || '')
  const segs = slug.split('/').slice(0, -1)
  return segs.length ? segs.join(' / ') : '根目录'
})
</script>

<template>
  <div data-v2-detail class="v2-detail">
    <div data-v2-measure class="v2-doc">
      <!-- 页头工具条：低于标题的重量，1px 细线收边；滚动后仍是同一条线（sticky） -->
      <div class="v2-doc-bar">
        <span class="v2-doc-path hidden sm:inline" :title="note?.slug || ''">{{ pathLabel }}</span>
        <div class="v2-doc-actions">
          <button
            v-if="note && !editing"
            type="button"
            data-v2-outline
            class="v2-doc-btn"
            title="目录与属性"
            aria-label="目录与属性"
            @click="emit('outline')"
          ><ListTree :size="15" /><span class="hidden sm:inline">目录</span></button>

          <template v-if="canManage && !editing">
            <button type="button" data-v2-edit class="v2-doc-btn" @click="emit('edit')">
              <Pencil :size="15" /><span class="hidden sm:inline">编辑</span>
            </button>
            <Menu v-model:open="menuOpen" :items="menuItems" @select="onSelect">
              <template #trigger>
                <button type="button" class="v2-doc-icon" title="更多操作" aria-label="更多操作">
                  <MoreHorizontal :size="16" />
                </button>
              </template>
            </Menu>
          </template>

          <template v-if="editing">
            <button type="button" class="v2-doc-btn" :disabled="busy" @click="emit('cancel')">
              <X :size="15" /><span class="hidden sm:inline">取消</span>
            </button>
            <button type="button" data-v2-save class="v2-doc-save" :disabled="busy" @click="emit('save')">
              <Save :size="15" />{{ busy ? '保存中…' : '保存' }}
            </button>
          </template>
        </div>
      </div>

      <NoteSurface
        v-model:draft="draft"
        :note="note"
        :error="error"
        :editing="editing"
        :draft-restored="draftRestored"
        :save-status="saveStatus"
        :saved-at="savedAt"
        :loading-next="loadingNext"
        chrome="plain"
        :breadcrumb="false"
        @retry-save="emit('retry-save')"
        @retry-load="emit('retry-load')"
        @discard-restored="emit('discard-restored')"
      />
    </div>
  </div>
</template>

<style scoped>
.v2-detail {
  /* 720px 目标，680–780 可用区间：窄屏时退化为满宽（保留 20px 页边距） */
  --v2-read-measure: 720px;
  padding: 0 20px calc(48px + env(safe-area-inset-bottom));
}
.v2-doc {
  width: 100%;
  max-width: var(--v2-read-measure);
  margin: 0 auto;
}
.v2-doc-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  margin-bottom: 20px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
  background: color-mix(in srgb, var(--canvas) 88%, transparent);
  backdrop-filter: blur(8px);
}
.v2-doc-path {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  color: var(--ink-3);
}
.v2-doc-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 2px;
}
.v2-doc-btn,
.v2-doc-icon,
.v2-doc-save {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--ink-2);
  background: transparent;
  transition: background 180ms cubic-bezier(0.22, 1, 0.36, 1), color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.v2-doc-icon { width: 32px; padding: 0; justify-content: center; color: var(--ink-3); }
.v2-doc-btn:hover,
.v2-doc-icon:hover { background: var(--surface-2); color: var(--ink); }
.v2-doc-save {
  padding: 0 12px;
  font-weight: 600;
  color: var(--accent-ink);
  background: var(--accent);
}
.v2-doc-save:disabled,
.v2-doc-btn:disabled { opacity: 0.5; }
@media (max-width: 639px) {
  .v2-detail { padding-inline: 16px; }
  .v2-doc-bar { margin-bottom: 14px; background: color-mix(in srgb, var(--canvas) 94%, transparent); }
  .v2-doc-actions { gap: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .v2-doc-btn, .v2-doc-icon, .v2-doc-save { transition-duration: 0.01ms !important; }
}
</style>
