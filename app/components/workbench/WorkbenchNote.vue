<script setup lang="ts">
import { Pencil, MoreHorizontal, Save, X, ListTree } from 'lucide-vue-next'

/**
 * 方案 C（v2-workbench）的右栏详情：**紧凑预览 + 显式进入编辑态**。
 *
 * 与 A/B 的结构差异（不是换色）：
 *   · A 是「大阅读列」，B 是「杂志篇头 + 纸面卡片」；C 是**工作台右栏**：
 *     顶部一条 32px 的紧凑信息条（路径 · 更新时间 · 字数），正文直接铺开、不留大页头，
 *     一切以「中栏连续切篇、右栏即时跟着换」为优先 —— 所以右栏没有任何独立滚动容器，
 *     它跟着外层 `main[data-scroll-root]` 一起滚。
 *   · C 的编辑是显式动作（按钮 / `e` 键由骨架转发），不会因为点一下正文就进编辑。
 *
 * 状态与正文都来自共享层（useNoteEditor / NoteSurface），这里只做版式。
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
const pathLabel = computed(() => {
  const segs = String(props.note?.slug || '').split('/').filter(Boolean)
  return segs.length ? segs.join(' / ') : ''
})
const dateText = computed(() => {
  const raw = props.note?.updatedAt
  if (!raw) return ''
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
})
const mins = computed(() => props.note?.readingTime || Math.max(1, Math.round((props.note?.content?.length || 0) / 400)))
const chars = computed(() => Number(props.note?.content?.length || 0))
</script>

<template>
  <article data-wb-note class="wb-note">
    <!-- 紧凑信息条：路径 · 更新时间 · 字数 · 动作（工作台里信息密度优先） -->
    <div class="wb-note-bar" data-wb-note-bar>
      <span class="wb-note-path" :title="pathLabel">{{ pathLabel }}</span>
      <span class="wb-note-dot" aria-hidden="true">·</span>
      <span v-if="dateText" class="wb-note-meta" data-wb-note-date>{{ dateText }}</span>
      <span class="wb-note-meta">{{ mins }} 分钟 / {{ chars }} 字</span>
      <div class="wb-note-actions">
        <button v-if="note && !editing" type="button" class="wb-note-btn" data-wb-outline title="目录与属性" aria-label="目录与属性" @click="emit('outline')"><ListTree :size="14" /></button>
        <template v-if="canManage && !editing">
          <button type="button" class="wb-note-btn" data-wb-edit @click="emit('edit')"><Pencil :size="14" /><span>编辑</span></button>
          <Menu v-model:open="menuOpen" :items="menuItems" @select="onSelect">
            <template #trigger>
              <button type="button" class="wb-note-btn wb-note-btn-icon" title="更多操作" aria-label="更多操作"><MoreHorizontal :size="15" /></button>
            </template>
          </Menu>
        </template>
        <template v-if="editing">
          <button type="button" class="wb-note-btn" :disabled="busy" @click="emit('cancel')"><X :size="14" /><span>取消</span></button>
          <button type="button" class="wb-note-btn wb-note-save" data-wb-save :disabled="busy" @click="emit('save')"><Save :size="14" />{{ busy ? '保存中…' : '保存' }}</button>
        </template>
      </div>
    </div>

    <div class="wb-note-body">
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
    <!-- 宽屏（≥1680）才出现的右侧目录轨：工作台的右栏在 2K/4K 上宽到 1900px，
         本来只能把正文顶在最左、右边空出一大片；这里把多出来的宽度交给目录与反链，
         正文保持可读行宽 —— 空间被用掉，而不是被浪费。窄屏仍走「目录」按钮的 Sheet。 -->
    <aside v-if="note" class="wb-note-rail" data-wb-note-rail>
      <TocRail :note="note" :backlinks="backlinks || 0" />
    </aside>
  </article>
</template>

<style>
.wb-note { padding: 0 16px calc(40px + env(safe-area-inset-bottom)); }
.wb-note-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 3px 0;
  margin-bottom: 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
  background: color-mix(in srgb, var(--canvas) 92%, transparent);
  backdrop-filter: blur(6px);
}
.wb-note-path { font-family: var(--font-mono, ui-monospace, monospace); font-size: 10.5px; color: var(--ink-3); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-note-dot { color: var(--ink-3); font-size: 10px; }
.wb-note-meta { font-size: 10.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; flex: none; }
.wb-note-actions { margin-left: auto; display: flex; align-items: center; gap: 2px; }
.wb-note-btn { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; white-space: nowrap; height: 26px; padding: 0 7px; border-radius: var(--wb-radius, 6px); font-size: 11px; color: var(--ink-2); background: transparent; transition: background var(--wb-motion, 160ms) var(--wb-ease, cubic-bezier(.22,1,.36,1)); }
.wb-note-btn:hover { background: var(--surface-2); color: var(--ink); }
.wb-note-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.wb-note-btn-icon { width: 26px; padding: 0; justify-content: center; }
.wb-note-save { color: var(--accent-ink); background: var(--accent); font-weight: 600; }
.wb-note-btn:disabled { opacity: .5; }
/* 右栏正文：比 A 略小半档，行高收紧 —— 中栏在侧，右栏要能在 1000px 宽里读得舒服。
   窄屏时靠 margin-inline:auto 居中；≥1680 交给下面的网格，把多出来的宽度给目录轨。 */
.wb-note-body { max-width: 760px; margin-inline: auto; }
.wb-note-bar { max-width: 760px; margin-inline: auto; }
.wb-note-rail { display: none; }
/* 宽屏工作台：正文 + 右侧目录两列并排，整块在右栏里居中。
   2K/4K 上右栏能宽到 1900px，只放 760px 正文会让右侧空掉一大片；
   这里把剩余宽度交给目录与反链，正文行宽仍受控。 */
@media (min-width: 1680px) {
  .wb-note {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 236px;
    column-gap: 32px;
    align-items: start;
    max-width: 1180px;
    margin-inline: auto;
  }
  .wb-note-bar { grid-column: 1 / -1; max-width: none; margin-inline: 0; }
  .wb-note-body { max-width: 820px; margin-inline: auto; width: 100%; }
  .wb-note-rail { display: block; position: sticky; top: 44px; }
}
[data-workbench-root] [data-article-body] { font-size: 14.5px; line-height: 1.85; }
[data-workbench-root] [data-article-body] h2 { margin-top: 1.5em; font-size: 19px; }
[data-workbench-root] [data-article-body] h3 { margin-top: 1.2em; font-size: 16px; }
[data-workbench-root] [data-article-body] pre { border-radius: var(--wb-radius, 6px); }
@media (max-width: 1023px) {
  .wb-note { padding-inline: 12px; }
  .wb-note-path { max-width: 40vw; }
}
@media (prefers-reduced-motion: reduce) {
  .wb-note-btn { transition-duration: .01ms !important; }
}
</style>
