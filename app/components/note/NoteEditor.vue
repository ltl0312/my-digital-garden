<script setup lang="ts">
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete'
import { Bold, Code, Columns2, Eye, Heading2, Italic, Link2, List, PenLine, Quote, Braces } from 'lucide-vue-next'
import { renderMarkdownPreview } from '~/utils/markdownPreview'

/**
 * CodeMirror 6 Markdown 编辑器（异步客户端组件，纯阅读访客零包开销）：
 * - 原生适配 10 套皮肤 CSS 变量（亮暗自动同步）
 * - 支持 Mod-s 保存、Tab 缩进、[[双链]] 自动补全、工具栏与分屏实时预览
 */
const props = withDefaults(defineProps<{
  chrome?: 'plain' | 'card'
}>(), { chrome: 'plain' })

const modelValue = defineModel<string>({ required: true })
const emit = defineEmits<{
  (e: 'save'): void
  (e: 'cancel'): void
}>()

type ViewMode = 'edit' | 'split' | 'preview'
const viewMode = ref<ViewMode>('edit')
const hostEl = ref<HTMLElement | null>(null)
const { entries, ensure } = useSearchIndex()

let view: EditorView | null = null
let syncingFromProp = false

const draftChars = computed(() => modelValue.value.replace(/\s/g, '').length)
const draftMinutes = computed(() => Math.max(1, Math.round(modelValue.value.length / 400)))

// 防抖预览，大文档编辑输入不卡主线程
const previewHtml = ref('')
let previewTimer: ReturnType<typeof setTimeout> | null = null
const schedulePreview = () => {
  if (viewMode.value === 'edit') return
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => {
    previewHtml.value = renderMarkdownPreview(modelValue.value)
  }, 120)
}
watch([modelValue, viewMode], schedulePreview, { immediate: true })

// [[双链]] 自动补全数据源（复用 useSearchIndex）
const wikiLinkCompletion = (context: CompletionContext) => {
  const match = context.matchBefore(/\[\[[^\]\n]*$/)
  if (!match) return null
  ensure()
  const typed = match.text.slice(2).toLowerCase()
  const options = entries.value
    .filter((e) => !typed || e.lowTitle.includes(typed) || e.lowSlug.includes(typed))
    .slice(0, 15)
    .map((e) => ({
      label: e.title,
      detail: e.dir || '根目录',
      apply: `[[${e.title}]]`,
      type: 'text',
    }))
  return {
    from: match.from,
    options,
    validFor: /^\[\[[^\]\n]*$/,
  }
}

const gardenTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--ink)',
    fontFamily: 'var(--font-mono)',
    fontSize: '14px',
    height: '100%',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.85',
    overflow: 'auto',
    padding: '14px 16px',
  },
  '.cm-content': {
    caretColor: 'var(--accent)',
    minHeight: '52vh',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--accent)',
    borderLeftWidth: '2px',
  },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: 'var(--accent-soft)',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--surface-3) 45%, transparent)',
  },
  '&.cm-focused': {
    outline: '2px solid var(--accent)',
    outlineOffset: '-2px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: 'var(--r-8)',
    boxShadow: 'var(--shadow-2)',
    color: 'var(--ink)',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--accent-soft)',
    color: 'var(--accent-text)',
  },
})

const mountEditor = () => {
  if (!hostEl.value || view) return
  const state = EditorState.create({
    doc: modelValue.value,
    extensions: [
      history(),
      markdown(),
      EditorView.lineWrapping,
      cmPlaceholder('开始编写 Markdown… 输入 [[ 可补全双链，⌘S / Ctrl+S 保存'),
      autocompletion({ override: [wikiLinkCompletion] }),
      keymap.of([
        {
          key: 'Mod-s',
          run: () => {
            emit('save')
            return true
          },
        },
        indentWithTab,
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      gardenTheme,
      EditorView.contentAttributes.of({ 'aria-label': '编辑笔记正文' }),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged || syncingFromProp) return
        modelValue.value = update.state.doc.toString()
      }),
    ],
  })
  view = new EditorView({ state, parent: hostEl.value })
}

const destroyEditor = () => {
  view?.destroy()
  view = null
}

// 外部 draft 变化（例如恢复草稿 / 放弃冲突重读）同步进 CodeMirror
watch(modelValue, (val) => {
  if (!view) return
  const cur = view.state.doc.toString()
  if (val === cur) return
  syncingFromProp = true
  view.dispatch({ changes: { from: 0, to: cur.length, insert: val } })
  syncingFromProp = false
})

watch(viewMode, (m) => {
  if (m === 'preview') destroyEditor()
  else nextTick(mountEditor)
})

// 工具栏快捷插入
const wrapSelection = (before: string, after = before, placeholder = '文本') => {
  if (!view) return
  const sel = view.state.selection.main
  const picked = view.state.sliceDoc(sel.from, sel.to) || placeholder
  const insert = `${before}${picked}${after}`
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + before.length, head: sel.from + before.length + picked.length },
  })
  view.focus()
}

const insertLinePrefix = (prefix: string) => {
  if (!view) return
  const sel = view.state.selection.main
  const line = view.state.doc.lineAt(sel.from)
  view.dispatch({
    changes: { from: line.from, to: line.from, insert: prefix },
    selection: { anchor: sel.from + prefix.length },
  })
  view.focus()
}

onMounted(() => {
  ensure()
  mountEditor()
})
onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer)
  destroyEditor()
})
</script>

<template>
  <div
    data-note-editor
    class="rounded-card border border-line overflow-hidden"
    :class="props.chrome === 'card' ? 'bg-surface' : 'bg-surface-2'"
  >
    <!-- 轻量工具栏 + 预览切换 -->
    <div class="px-2.5 py-1.5 border-b border-line bg-surface flex flex-wrap items-center gap-1">
      <div v-if="viewMode !== 'preview'" class="flex items-center gap-0.5 flex-wrap">
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="二级标题" aria-label="二级标题" @click="insertLinePrefix('## ')"><Heading2 :size="15" /></button>
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="加粗" aria-label="加粗" @click="wrapSelection('**', '**', '加粗文字')"><Bold :size="15" /></button>
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="斜体" aria-label="斜体" @click="wrapSelection('*', '*', '斜体文字')"><Italic :size="15" /></button>
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="行内代码" aria-label="行内代码" @click="wrapSelection('`', '`', 'code')"><Code :size="15" /></button>
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="代码块" aria-label="代码块" @click="wrapSelection('```\n', '\n```', '// code')"><Braces :size="15" /></button>
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="引用" aria-label="引用" @click="insertLinePrefix('> ')"><Quote :size="15" /></button>
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="无序列表" aria-label="无序列表" @click="insertLinePrefix('- ')"><List :size="15" /></button>
        <button type="button" class="w-8 h-8 rounded-xs inline-flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2" title="插入双链" aria-label="插入双链" @click="wrapSelection('[[', ']]', '笔记标题')"><Link2 :size="15" /></button>
      </div>

      <div class="ml-auto inline-flex items-center rounded-ctl border border-line bg-surface-2 p-0.5" role="group" aria-label="编辑视图模式">
        <button
          type="button"
          class="h-7 px-2 rounded-xs text-ds-xs inline-flex items-center gap-1 transition-colors duration-micro"
          :class="viewMode === 'edit' ? 'bg-accent text-[var(--accent-ink)] font-semibold' : 'text-ink-2 hover:text-ink'"
          :aria-pressed="viewMode === 'edit'"
          @click="viewMode = 'edit'"
        ><PenLine :size="12" />编辑</button>
        <button
          type="button"
          class="hidden md:inline-flex h-7 px-2 rounded-xs text-ds-xs items-center gap-1 transition-colors duration-micro"
          :class="viewMode === 'split' ? 'bg-accent text-[var(--accent-ink)] font-semibold' : 'text-ink-2 hover:text-ink'"
          :aria-pressed="viewMode === 'split'"
          @click="viewMode = 'split'"
        ><Columns2 :size="12" />分屏</button>
        <button
          type="button"
          class="h-7 px-2 rounded-xs text-ds-xs inline-flex items-center gap-1 transition-colors duration-micro"
          :class="viewMode === 'preview' ? 'bg-accent text-[var(--accent-ink)] font-semibold' : 'text-ink-2 hover:text-ink'"
          :aria-pressed="viewMode === 'preview'"
          @click="viewMode = 'preview'"
        ><Eye :size="12" />预览</button>
      </div>
    </div>

    <!-- 编辑与实时预览主体 -->
    <div
      class="h-[64vh] min-h-[360px]"
      :class="viewMode === 'split' ? 'grid grid-cols-2 divide-x divide-[var(--line)]' : ''"
    >
      <div v-if="viewMode !== 'preview'" ref="hostEl" class="h-full min-h-0 overflow-hidden" />
      <div
        v-if="viewMode !== 'edit'"
        class="h-full min-h-0 overflow-y-auto px-5 py-4 bg-surface prose dark:prose-invert max-w-none text-ink-2 leading-prose"
        v-html="previewHtml"
      />
    </div>

    <!-- 状态栏 -->
    <div class="px-3.5 py-2 border-t border-line bg-surface flex items-center justify-between gap-2 text-ds-xs text-ink-3 font-mono">
      <span>{{ draftChars }} 字 · 预计 {{ draftMinutes }} 分钟</span>
      <span class="hidden sm:inline">⌘S 保存 · [[ 补全双链 · Tab 缩进</span>
    </div>
  </div>
</template>
