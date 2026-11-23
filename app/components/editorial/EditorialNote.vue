<script setup lang="ts">
import { Calendar, Clock, ListTree, Pencil, MoreHorizontal, Save, X, ChevronDown } from 'lucide-vue-next'

/**
 * 方案 B（v2-editorial）的详情：**篇头 → 元信息 → 正文**，三段落在同一条阅读轴（736px）上。
 *
 * 与 A 的结构差异（不是换色）：
 *   · A 把工具收进一条 sticky 文档条，正文第一屏直接是标题；
 *   · B 先给一块「杂志篇头」（分类 kicker + 大字标题 + 元信息行），工具条只在篇头右侧，
 *     正文装进出版物质感的卡片（NoteSurface 的 chrome="card"），引用块 / 代码块有独立卡片底；
 *   · B 的目录是**篇头下方的内联折叠块**（`data-ed-outline-panel`），既不占常驻栏也不弹抽屉 ——
 *     展开时铺在同一条轴线上，收起不占高度。
 *
 * 编辑状态、保存、草稿、大纲全部来自共享层（useNoteEditor / useNoteOutline / NoteSurface），
 * 这里只负责版式与「篇头写什么」。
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
  (e: 'select', key: string): void
}>()

const menuOpen = ref(false)
const outlineOpen = ref(false)
const noteRef = computed(() => props.note)
const { headings, activeIdx, scrollTo } = useNoteOutline(noteRef)

/** 顶栏「更新于」：把真实 updatedAt 交给骨架；没有就留空，骨架整块不渲染（不摆「未记录」） */
const docUpdated = useState<string>('shell-doc-updated', () => '')
/**
 * 只写客户端：SSR 期间顶栏先不显示「更新于」，挂载后再补。
 * 若在 setup 里 immediate 写入，服务端渲染顶栏时还读不到这个值，
 * 客户端却读得到 —— 首帧 HTML 与客户端状态不一致，Vue 会报 hydration mismatch。
 */
const syncDocUpdated = () => { docUpdated.value = String(props.note?.updatedAt || '') }
onMounted(syncDocUpdated)
watch(() => props.note?.updatedAt, syncDocUpdated)
onBeforeUnmount(() => { docUpdated.value = '' })

const onSelect = (key: string) => { menuOpen.value = false; emit('select', key) }

const segs = computed(() => String(props.note?.slug || '').split('/').filter(Boolean))
/** 分类 kicker：目录段（末段是篇名，已经在大标题里了） */
const kicker = computed(() => segs.value.slice(0, -1).join(' / ') || '根目录')
const dateText = computed(() => {
  const raw = props.note?.updatedAt
  if (!raw) return ''
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
})
const mins = computed(() => props.note?.readingTime || Math.max(1, Math.round((props.note?.content?.length || 0) / 400)))
const tags = computed<string[]>(() => noteTagNames(props.note?.tags, 6))
const jump = (i: number) => scrollTo(i)
</script>

<template>
  <article data-ed-note class="ed-note">
    <div class="ed-column">
      <!-- 篇头：分类 → 大标题 → 元信息（更新时间 / 阅读时长 / 标签） -->
      <header class="ed-masthead" data-ed-masthead>
        <div class="ed-masthead-main">
          <p class="ed-kicker-lg" data-ed-kicker>{{ kicker }}</p>
          <h1 class="ed-h1" data-ed-title>{{ note?.title || '未命名' }}</h1>
          <div class="ed-meta">
            <span v-if="note?.maturity" class="ed-meta-item" data-ed-maturity><StatusBadge :maturity="note.maturity" /></span>
            <span v-if="dateText" class="ed-meta-item" data-ed-date><Calendar :size="13" />更新于 {{ dateText }}</span>
            <span class="ed-meta-item"><Clock :size="13" />约 {{ mins }} 分钟</span>
            <span v-if="backlinks" class="ed-meta-item">{{ backlinks }} 条反链</span>
            <span v-for="t in tags" :key="t" class="ed-tag"># {{ t }}</span>
          </div>
        </div>

        <div class="ed-actions">
          <button
            v-if="note && !editing && headings.length"
            type="button"
            data-ed-outline
            class="ed-btn"
            :aria-expanded="outlineOpen"
            title="本篇目录"
            @click="outlineOpen = !outlineOpen"
          ><ListTree :size="15" /><span class="hidden sm:inline">目录</span><ChevronDown :size="12" class="ed-caret" :class="{ 'is-open': outlineOpen }" /></button>

          <template v-if="canManage && !editing">
            <button type="button" data-ed-edit class="ed-btn" @click="emit('edit')"><Pencil :size="15" /><span class="hidden sm:inline">编辑</span></button>
            <Menu v-model:open="menuOpen" :items="menuItems" @select="onSelect">
              <template #trigger>
                <button type="button" class="ed-btn ed-btn-icon" title="更多操作" aria-label="更多操作"><MoreHorizontal :size="16" /></button>
              </template>
            </Menu>
          </template>

          <template v-if="editing">
            <button type="button" class="ed-btn" :disabled="busy" @click="emit('cancel')"><X :size="15" /><span class="hidden sm:inline">取消</span></button>
            <button type="button" data-ed-save class="ed-btn ed-btn-primary" :disabled="busy" @click="emit('save')"><Save :size="15" />{{ busy ? '保存中…' : '保存' }}</button>
          </template>
        </div>
      </header>

      <!-- 目录：内联折叠块，铺在同一条阅读轴上（B 不收侧栏） -->
      <nav v-if="outlineOpen && headings.length" class="ed-outline" data-ed-outline-panel aria-label="本篇目录">
        <button
          v-for="(h, i) in headings"
          :key="`${h.level}-${i}`"
          type="button"
          class="ed-outline-item"
          :class="{ 'is-active': i === activeIdx }"
          :style="{ paddingLeft: (h.level === 3 ? 26 : 12) + 'px' }"
          @click="jump(i)"
        >{{ h.title }}</button>
      </nav>

      <!-- 正文卡片：出版物质感（引用块 / 代码块在这里被重新装框） -->
      <div class="ed-paper" :class="{ 'is-editing': editing }">
        <NoteSurface
          v-model:draft="draft"
          :note="note"
          :error="error"
          :editing="editing"
          :draft-restored="draftRestored"
          :save-status="saveStatus"
          :saved-at="savedAt"
          :loading-next="loadingNext"
          chrome="card"
          :breadcrumb="false"
          :header="false"
          @retry-save="emit('retry-save')"
          @retry-load="emit('retry-load')"
          @discard-restored="emit('discard-restored')"
        />
      </div>
    </div>
  </article>
</template>

<style>
.ed-note { padding: 0 18px calc(56px + env(safe-area-inset-bottom)); }
.ed-column { width: 100%; max-width: var(--ed-measure, 736px); margin: 0 auto; }

/* 篇头：大字号、宽字距、留白充足 —— 与 A 的工具条式页头明显不同 */
.ed-masthead { display: flex; align-items: flex-start; gap: 16px; padding: 28px 0 20px; }
.ed-masthead-main { min-width: 0; flex: 1; }
.ed-kicker-lg { font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 10px; }
.ed-h1 { font-size: clamp(26px, 3.4vw, 34px); line-height: 1.22; font-weight: 700; letter-spacing: -0.015em; color: var(--ink); }
.ed-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: 14px; font-size: 12px; color: var(--ink-3); }
.ed-meta-item { display: inline-flex; align-items: center; gap: 5px; font-variant-numeric: tabular-nums; }
.ed-tag { padding: 2px 8px; border-radius: 999px; background: var(--surface-2); color: var(--ink-2); font-size: 11px; }
.ed-actions { display: flex; align-items: center; gap: 4px; padding-top: 6px; flex: none; }
.ed-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px; border-radius: var(--ed-radius-sm, 10px); font-size: 12px; color: var(--ink-2); background: transparent; border: 1px solid transparent; transition: background var(--ed-motion, 200ms) var(--ed-ease, cubic-bezier(.22,1,.36,1)), border-color var(--ed-motion, 200ms) var(--ed-ease, cubic-bezier(.22,1,.36,1)); }
.ed-btn:hover { background: var(--surface-2); border-color: var(--line); color: var(--ink); }
.ed-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.ed-btn-icon { width: 32px; padding: 0; justify-content: center; }
.ed-btn-primary { color: var(--accent-ink); background: var(--accent); border-color: transparent; font-weight: 600; }
.ed-btn-primary:hover { background: var(--accent); color: var(--accent-ink); filter: brightness(1.04); }
.ed-btn:disabled { opacity: .5; }
.ed-caret { transition: transform var(--ed-motion, 200ms) var(--ed-ease, cubic-bezier(.22,1,.36,1)); opacity: .7; }
.ed-caret.is-open { transform: rotate(180deg); }

/* 内联目录：同轴、无边框重量，靠左侧 2px 线定位层级 */
.ed-outline { margin: 0 0 18px; padding: 10px 0; border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent); border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent); display: grid; gap: 1px; animation: ed-outline-in 180ms var(--ed-ease, cubic-bezier(.22,1,.36,1)); }
.ed-outline-item { text-align: left; font-size: 13px; line-height: 1.9; color: var(--ink-2); border-left: 2px solid transparent; transition: color 160ms var(--ed-ease), border-color 160ms var(--ed-ease); }
.ed-outline-item:hover { color: var(--ink); }
.ed-outline-item.is-active { color: var(--ink); border-left-color: var(--accent); }
@keyframes ed-outline-in { from { opacity: 0; transform: translateY(-4px) } to { opacity: 1; transform: none } }

/* 正文「纸面」：出版物质感的大圆角面板 */
.ed-paper { background: var(--surface); border: 1px solid color-mix(in srgb, var(--line) 80%, transparent); border-radius: var(--ed-radius, 14px); padding: 26px 28px 30px; box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 4%, transparent); }
.ed-paper.is-editing { padding-bottom: 20px; }

/* 正文排版节奏：B 专属（只作用于 B 根节点下的正文，A / Classic 字节不变） */
[data-editorial-root] [data-article-body] { font-size: 15.5px; line-height: 1.92; }
[data-editorial-root] [data-article-body] > p { margin-block: 0.95em; }
[data-editorial-root] [data-article-body] h2 { margin-top: 1.9em; margin-bottom: .7em; font-size: 21px; line-height: 1.35; letter-spacing: -0.01em; }
[data-editorial-root] [data-article-body] h3 { margin-top: 1.5em; margin-bottom: .55em; font-size: 17px; }
[data-editorial-root] [data-article-body] blockquote {
  margin: 1.4em 0;
  padding: 14px 18px;
  border-left: 3px solid color-mix(in srgb, var(--accent) 55%, transparent);
  border-radius: 0 var(--ed-radius-sm, 10px) var(--ed-radius-sm, 10px) 0;
  background: color-mix(in srgb, var(--surface-2) 80%, transparent);
  color: var(--ink-2);
}
[data-editorial-root] [data-article-body] blockquote > :first-child { margin-top: 0; }
[data-editorial-root] [data-article-body] blockquote > :last-child { margin-bottom: 0; }
[data-editorial-root] [data-article-body] pre {
  margin: 1.4em 0;
  padding: 16px 18px;
  border-radius: var(--ed-radius, 14px);
  border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
  background: var(--code-bg, var(--surface-2));
  font-size: 12.5px;
  line-height: 1.75;
  overflow-x: auto;
}
[data-editorial-root] [data-article-body] table { width: 100%; border-collapse: collapse; margin: 1.4em 0; font-size: 13px; }
[data-editorial-root] [data-article-body] th,
[data-editorial-root] [data-article-body] td { border-bottom: 1px solid var(--line); padding: 8px 10px; text-align: left; }
[data-editorial-root] [data-article-body] img { border-radius: var(--ed-radius, 14px); }

@media (max-width: 639px) {
  .ed-note { padding-inline: 14px; }
  .ed-masthead { flex-direction: column; gap: 12px; padding-top: 18px; }
  .ed-actions { padding-top: 0; }
  .ed-h1 { font-size: 24px; }
  .ed-paper { padding: 16px 14px 22px; }
  [data-editorial-root] [data-article-body] { font-size: 15px; line-height: 1.86; }
}
@media (prefers-reduced-motion: reduce) {
  .ed-btn, .ed-caret, .ed-outline-item { transition-duration: .01ms !important; }
  .ed-outline { animation-duration: .01ms !important; }
}
</style>
