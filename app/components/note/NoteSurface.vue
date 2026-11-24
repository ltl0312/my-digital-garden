<script setup lang="ts">
import { History, Info } from 'lucide-vue-next'

/**
 * 正文的**读 / 写同一轴线**：阅读态（ArticleReader）与编辑态（textarea）在这里切换，
 * 两者的可用宽度、页边距、行首位置完全一致 —— 「点编辑，正文不跳」是这个组件唯一的职责。
 *
 * 三套 V2 壳（A/B/C）都挂它；Classic 保持自己的模板不动（零回归）。
 * 状态与动作由 `useNoteEditor` 提供，这里只负责把「发生了什么」emit 出去：
 * 保存、重试、丢弃草稿、重取。壳不碰业务，组件不碰路由。
 */
const props = withDefaults(defineProps<{
  note: any
  error?: any
  editing?: boolean
  draftRestored?: boolean
  /** 'idle'|'saving'|'queued'|'saved'|'timeout'|'conflict'（由 useNoteEditor 给） */
  saveStatus?: string
  savedAt?: string
  /** 换篇时旧正文保留 + 顶部 2px 进度 */
  loadingNext?: boolean
  /** 'plain' 去框化（A / C）；'card' 带面板底（B 的出版物质感） */
  chrome?: 'plain' | 'card'
  /** 正文顶部的路径面包屑：壳自己已有文档条路径时传 false，避免同屏两行重复 */
  breadcrumb?: boolean
  /** 是否渲染 ArticleReader 自带的文章头（B 已自画篇头，传 false 避免同屏两个标题） */
  header?: boolean
}>(), { chrome: 'plain', breadcrumb: true, header: true })

const draft = defineModel<string>('draft', { required: true })
const emit = defineEmits<{
  (e: 'retry-save'): void
  (e: 'retry-load'): void
  (e: 'discard-restored'): void
}>()

const draftChars = computed(() => draft.value.replace(/\s/g, '').length)
const draftMinutes = computed(() => Math.max(1, Math.round(draft.value.length / 400)))
</script>

<template>
  <div class="note-surface">
    <!-- 换篇进度：旧正文不撤，只在顶部给一条 2px 指示 -->
    <div
      v-if="loadingNext"
      data-v2-progress
      class="sticky top-0 z-20 mb-3 h-[2px] overflow-hidden rounded-full bg-[var(--accent-soft)]"
    >
      <div class="h-full w-1/3 bg-accent v2-progress-bar"></div>
    </div>

    <!-- 恢复本地草稿（进页面 / 点编辑时命中未保存草稿才有） -->
    <div
      v-if="draftRestored"
      data-note-draft-restored
      class="mb-4 flex items-center gap-2 rounded-[8px] bg-[var(--accent-soft)] px-3 py-2 text-ds-sm text-ink-2"
    >
      <History class="w-4 h-4 shrink-0 text-accent-text" />
      <p class="flex-1 leading-summary">已恢复上次未保存的编辑</p>
      <button
        type="button"
        class="shrink-0 h-[26px] rounded-[6px] px-2 text-ds-xs text-ink-3 transition-colors duration-micro hover:text-ink"
        @click="emit('discard-restored')"
      >丢弃</button>
    </div>

    <!-- 编辑态警示条 -->
    <div
      v-if="editing"
      class="mb-4 flex items-start gap-2 rounded-[8px] border border-line px-3 py-2"
    >
      <Info class="w-4 h-4 mt-0.5 shrink-0 text-accent-text" />
      <p class="text-ds-sm leading-summary text-ink-2">
        编辑的是 vault 中的 Markdown 源文件，<b class="font-semibold">保存后写入磁盘，watcher 自动同步入库</b>；同步完成前列表与统计可能短暂滞后。
      </p>
    </div>

    <SaveState
      v-if="editing || (saveStatus && saveStatus !== 'idle')"
      :status="(saveStatus as any) || 'idle'"
      :saved-at="savedAt || ''"
      class="mb-4"
      @retry="emit('retry-save')"
    />

    <!-- 取数失败：先给错误态，绝不能退回上一篇正文 -->
    <EmptyState
      v-if="error && !editing"
      variant="error"
      title="笔记加载失败"
      :reason="error?.data?.message || error?.message || '网络或服务端异常，未能取到这篇笔记。'"
      @retry="emit('retry-load')"
    />

    <ArticleReader v-else-if="note && !editing" :note="note" :breadcrumb="breadcrumb" :header="header" />

    <div v-else-if="editing" data-note-editor>
      <textarea
        v-model="draft"
        spellcheck="false"
        class="note-editor block w-full resize-y bg-transparent text-ink font-mono text-ds-sm leading-prose outline-none"
        :class="chrome === 'card'
          ? 'h-[62vh] rounded-[12px] border border-line bg-surface-2 p-4 focus:border-[color:var(--accent-60)]'
          : 'h-[64vh] rounded-[8px] border border-transparent px-0 py-1 focus:border-transparent'"
      ></textarea>
      <div class="mt-3 flex items-center justify-between border-t border-line pt-2 text-ds-xs text-ink-3 font-mono">
        <span>{{ draftChars }} 字</span>
        <span>预计 {{ draftMinutes }} 分钟</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 去框化的编辑区：与阅读态同轴线，聚焦时不加外发光，只让 caret 与光标行说话 */
.note-editor:focus-visible { outline: none; box-shadow: none; }
</style>
