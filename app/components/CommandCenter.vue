<script setup lang="ts">
import { Compass, FilePlus2, FileText, Layers, Moon, Palette, Search, Sparkles, Sun, Terminal, X } from 'lucide-vue-next'
import { SKIN_META } from '#shared/skins'
import { LAYOUT_MODE_META } from '~/utils/layoutMode'
import { highlightHtml } from '~/composables/useNoteList'

/**
 * 全站统一检索与命令中心（合并原 CommandPalette + OmniBar + 后台语义检索）：
 * - 默认「综合」：0ms 本地标题/路径命中 + 220ms 服务端全文片段高亮（去重合并）
 * - 「语义」：调用 GET /api/search/semantic，对所有已登录用户开放
 * - 「命令」：按 canManage 严格过滤写命令，支持全部 10 套皮肤、3 档布局、沉浸与明暗切换
 * 快捷前缀：输入 `>` 直达命令，输入 `~` 直达语义搜索。
 */
const open = defineModel<boolean>('open', { default: false })

type TabKey = 'all' | 'semantic' | 'commands'
interface SearchRow {
  id: string
  kind: 'note' | 'semantic' | 'command'
  slug?: string
  title: string
  subtitle?: string
  snippetHtml?: string
  scoreLabel?: string
  icon?: any
  run: () => void
}

const router = useRouter()
const requestFetch = useRequestFetch()
const { query: queryLocal, ensure: ensureLocal } = useSearchIndex()
const { canManage } = useRoles()
const { skin, setSkin } = useSkin()
const { isDark, toggleTheme } = useTheme()
const { setLayoutMode, toggleImmersive, isImmersive } = useAppVersion()

const rawQuery = ref('')
const tab = ref<TabKey>('all')
const active = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const listId = useId()

const serverNotes = ref<any[]>([])
const semanticHits = ref<{ slug: string; title: string; path: string; score: number }[]>([])
const hitQuery = ref('')
const loadingServer = ref(false)
const searchError = ref(false)

let debounceTimer: ReturnType<typeof setTimeout> | null = null
let reqSeq = 0
let lastFocused: HTMLElement | null = null

const effectiveTab = computed<TabKey>(() => {
  if (rawQuery.value.startsWith('>')) return 'commands'
  if (rawQuery.value.startsWith('~')) return 'semantic'
  return tab.value
})

const cleanQuery = computed(() => {
  const s = rawQuery.value.trim()
  if (s.startsWith('>') || s.startsWith('~')) return s.slice(1).trim()
  return s
})

const noteHref = (slug: string) => `/notes/${slug.split('/').map(encodeURIComponent).join('/')}`
const goNote = (slug: string) => {
  open.value = false
  void router.push(noteHref(slug))
}

const allCommands = computed<SearchRow[]>(() => {
  const cmds: SearchRow[] = []
  if (canManage.value) {
    cmds.push({
      id: 'cmd:new-note',
      kind: 'command',
      title: '新建笔记',
      subtitle: '在知识库中创建一篇新 Markdown',
      icon: FilePlus2,
      run: () => window.dispatchEvent(new CustomEvent('garden:new-note')),
    })
  }
  cmds.push(
    {
      id: 'cmd:browse',
      kind: 'command',
      title: '分类索引',
      subtitle: '按目录 / 类型 / 成熟度 / 领域浏览',
      icon: Compass,
      run: () => { void router.push('/browse') },
    },
    {
      id: 'cmd:theme',
      kind: 'command',
      title: isDark.value ? '切换到亮色模式' : '切换到暗色模式',
      subtitle: '明暗主题',
      icon: isDark.value ? Sun : Moon,
      run: () => toggleTheme(),
    },
    {
      id: 'cmd:immersive',
      kind: 'command',
      title: isImmersive.value ? '退出沉浸专注' : '进入沉浸专注',
      subtitle: '独立专注层，退出回到原布局',
      icon: Layers,
      run: () => { void toggleImmersive() },
    }
  )
  for (const m of LAYOUT_MODE_META) {
    cmds.push({
      id: `cmd:layout:${m.mode}`,
      kind: 'command',
      title: `切换布局：${m.label}`,
      subtitle: m.hint,
      icon: Layers,
      run: () => { void setLayoutMode(m.mode) },
    })
  }
  for (const s of SKIN_META) {
    cmds.push({
      id: `cmd:skin:${s.id}`,
      kind: 'command',
      title: `切换皮肤：${s.label}${skin.value === s.id ? '（当前）' : ''}`,
      subtitle: s.hint,
      icon: Palette,
      run: () => setSkin(s.id),
    })
  }
  return cmds
})

const triggerRemoteSearch = () => {
  if (debounceTimer) clearTimeout(debounceTimer)
  const mode = effectiveTab.value
  const needle = cleanQuery.value
  if (mode === 'commands') {
    loadingServer.value = false
    searchError.value = false
    return
  }
  debounceTimer = setTimeout(async () => {
    const seq = ++reqSeq
    searchError.value = false
    if (mode === 'semantic') {
      if (!needle) { semanticHits.value = []; loadingServer.value = false; return }
      loadingServer.value = true
      try {
        const res = await requestFetch<{ items: any[] }>('/api/search/semantic' as string, {
          query: { q: needle, limit: 12 },
        })
        if (seq === reqSeq) {
          semanticHits.value = res?.items || []
          hitQuery.value = needle
        }
      } catch {
        if (seq === reqSeq) { semanticHits.value = []; searchError.value = true }
      } finally {
        if (seq === reqSeq) loadingServer.value = false
      }
      return
    }
    loadingServer.value = true
    try {
      const res = await requestFetch<{ notes: any[] }>('/api/notes' as string, {
        query: { q: needle, pageSize: 10 },
      })
      if (seq === reqSeq) {
        serverNotes.value = res?.notes || []
        hitQuery.value = needle
      }
    } catch {
      if (seq === reqSeq) { serverNotes.value = []; searchError.value = true }
    } finally {
      if (seq === reqSeq) loadingServer.value = false
    }
  }, 200)
}

const rows = computed<SearchRow[]>(() => {
  const mode = effectiveTab.value
  const q = cleanQuery.value
  const qLow = q.toLowerCase()

  if (mode === 'commands') {
    if (!qLow) return allCommands.value
    return allCommands.value.filter(
      (c) => c.title.toLowerCase().includes(qLow) || (c.subtitle || '').toLowerCase().includes(qLow)
    )
  }

  if (mode === 'semantic') {
    return semanticHits.value.map((h) => ({
      id: `sem:${h.slug}`,
      kind: 'semantic' as const,
      slug: h.slug,
      title: h.title,
      subtitle: h.path,
      scoreLabel: `${Math.round((h.score || 0) * 100)}%`,
      icon: Sparkles,
      run: () => goNote(h.slug),
    }))
  }

  // 综合模式：本地即时标题命中 + 服务端全文片段命中（按 slug 去重，优先保留带 snippet 的服务端条目）
  const map = new Map<string, SearchRow>()
  for (const n of serverNotes.value) {
    map.set(n.slug, {
      id: `note:${n.slug}`,
      kind: 'note',
      slug: n.slug,
      title: n.title,
      subtitle: n.summary || n.slug,
      snippetHtml: n.snippet ? highlightHtml(n.snippet, hitQuery.value) : undefined,
      icon: FileText,
      run: () => goNote(n.slug),
    })
  }
  if (q) {
    for (const h of queryLocal(q, 8)) {
      if (!map.has(h.slug)) {
        map.set(h.slug, {
          id: `local:${h.slug}`,
          kind: 'note',
          slug: h.slug,
          title: h.title,
          subtitle: h.dir || '根目录',
          icon: FileText,
          run: () => goNote(h.slug),
        })
      }
    }
  }
  const list = [...map.values()]
  if (!q) {
    // 空输入时在最近笔记下方追加常用快捷命令
    return [...list.slice(0, 6), ...allCommands.value.slice(0, 4)]
  }
  return list
})

watch([rawQuery, tab], () => {
  active.value = 0
  if (open.value) triggerRemoteSearch()
})

watch(open, async (v) => {
  if (v) {
    lastFocused = document.activeElement as HTMLElement | null
    ensureLocal()
    active.value = 0
    await nextTick()
    inputRef.value?.focus()
    triggerRemoteSearch()
  } else {
    if (debounceTimer) clearTimeout(debounceTimer)
    rawQuery.value = ''
    tab.value = 'all'
    serverNotes.value = []
    semanticHits.value = []
    searchError.value = false
    nextTick(() => lastFocused?.focus?.())
  }
})

const move = (delta: number) => {
  const n = rows.value.length
  if (!n) return
  active.value = (active.value + delta + n) % n
  nextTick(() => {
    listRef.value?.querySelectorAll('[data-cmd-item]')[active.value]?.scrollIntoView({ block: 'nearest' })
  })
}

const pickRow = (row: SearchRow) => {
  open.value = false
  row.run()
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); open.value = false; return }
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1); return }
  if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); return }
  if (e.key === 'Enter') {
    e.preventDefault()
    const item = rows.value[active.value]
    if (item) pickRow(item)
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-micro ease-dawn"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-micro ease-dawn"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-[1250] bg-[color-mix(in_srgb,var(--ink)_42%,transparent)] flex items-start justify-center pt-6 px-3 sm:pt-16 sm:px-4"
        @click.self="open = false"
        @keydown="onKeydown"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="全站检索与命令中心"
          class="w-full max-w-2xl rounded-overlay border border-line-strong bg-surface shadow-ds3 overflow-hidden"
        >
          <!-- 输入区 -->
          <div class="px-4 py-3 border-b border-line flex items-center gap-3">
            <Search class="w-4 h-4 text-accent-text shrink-0" aria-hidden="true" />
            <input
              ref="inputRef"
              v-model="rawQuery"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              :aria-expanded="open"
              :aria-controls="listId"
              :aria-activedescendant="rows[active] ? `${listId}-${active}` : undefined"
              aria-label="搜索笔记、正文、语义或输入命令"
              placeholder="搜索标题/正文…（前缀 ~ 语义搜索，> 快捷命令）"
              class="w-full bg-transparent text-ds-base text-ink placeholder-ink-3 outline-none"
            />
            <button
              v-if="rawQuery"
              type="button"
              class="w-7 h-7 rounded-ctl inline-flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-3 shrink-0"
              aria-label="清空输入"
              @click="rawQuery = ''; inputRef?.focus()"
            ><X :size="14" /></button>
            <button
              type="button"
              class="px-2 py-1 rounded-ctl text-ds-xs font-mono text-ink-3 bg-surface-3 hover:text-ink shrink-0"
              aria-label="关闭搜索面板"
              @click="open = false"
            >ESC</button>
          </div>

          <!-- 模式切换条 -->
          <div class="px-3 py-2 border-b border-line bg-surface-2 flex items-center gap-1.5" role="tablist" aria-label="检索模式">
            <button
              type="button"
              role="tab"
              :aria-selected="effectiveTab === 'all'"
              class="h-7 px-2.5 rounded-ctl text-ds-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-micro"
              :class="effectiveTab === 'all' ? 'bg-accent-soft text-accent-text font-semibold' : 'text-ink-2 hover:bg-surface-3'"
              @click="tab = 'all'; if (rawQuery.startsWith('>') || rawQuery.startsWith('~')) rawQuery = rawQuery.slice(1)"
            ><Search :size="12" />标题与正文</button>
            <button
              type="button"
              role="tab"
              :aria-selected="effectiveTab === 'semantic'"
              class="h-7 px-2.5 rounded-ctl text-ds-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-micro"
              :class="effectiveTab === 'semantic' ? 'bg-accent-soft text-accent-text font-semibold' : 'text-ink-2 hover:bg-surface-3'"
              @click="tab = 'semantic'; if (rawQuery.startsWith('>')) rawQuery = rawQuery.slice(1)"
            ><Sparkles :size="12" />语义相关</button>
            <button
              type="button"
              role="tab"
              :aria-selected="effectiveTab === 'commands'"
              class="h-7 px-2.5 rounded-ctl text-ds-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-micro"
              :class="effectiveTab === 'commands' ? 'bg-accent-soft text-accent-text font-semibold' : 'text-ink-2 hover:bg-surface-3'"
              @click="tab = 'commands'; if (rawQuery.startsWith('~')) rawQuery = rawQuery.slice(1)"
            ><Terminal :size="12" />快捷命令</button>
          </div>

          <!-- 结果列表 -->
          <div
            :id="listId"
            ref="listRef"
            role="listbox"
            aria-label="检索结果"
            class="max-h-[58vh] sm:max-h-96 overflow-y-auto p-2 space-y-0.5"
          >
            <p v-if="searchError" class="p-6 text-center text-ds-sm text-danger">检索服务暂时不可用，请稍后重试。</p>
            <p v-else-if="loadingServer && !rows.length" class="p-6 text-center text-ds-sm text-ink-3">搜索中…</p>
            <template v-else-if="rows.length">
              <button
                v-for="(item, i) in rows"
                :id="`${listId}-${i}`"
                :key="item.id"
                type="button"
                role="option"
                data-cmd-item
                :aria-selected="i === active"
                class="w-full text-left px-3 py-2.5 rounded-ctl flex items-start gap-3 transition-colors duration-micro"
                :class="i === active ? 'bg-accent-soft' : 'hover:bg-surface-3'"
                @click="pickRow(item)"
                @mousemove="active = i"
              >
                <component
                  :is="item.icon || FileText"
                  class="w-4 h-4 mt-0.5 shrink-0"
                  :class="i === active ? 'text-accent-text' : 'text-ink-3'"
                />
                <span class="min-w-0 flex-1">
                  <span class="flex items-center justify-between gap-2">
                    <span class="text-ds-sm font-semibold text-ink truncate">{{ item.title }}</span>
                    <span v-if="item.scoreLabel" class="text-ds-xs font-mono text-accent-text shrink-0">{{ item.scoreLabel }}</span>
                  </span>
                  <span
                    v-if="item.snippetHtml"
                    class="block mt-0.5 text-ds-xs text-ink-2 line-clamp-2 [&_mark]:bg-accent-soft [&_mark]:text-accent-text [&_mark]:rounded-xs [&_mark]:px-0.5"
                    v-html="item.snippetHtml"
                  />
                  <span v-else-if="item.subtitle" class="block mt-0.5 text-ds-xs text-ink-3 truncate">{{ item.subtitle }}</span>
                </span>
              </button>
            </template>
            <p v-else-if="effectiveTab === 'semantic' && !cleanQuery" class="p-6 text-center text-ds-sm text-ink-3">
              输入一句话描述你想找的概念，例如「Redis 缓存击穿怎么防」。
            </p>
            <p v-else-if="effectiveTab === 'semantic'" class="p-6 text-center text-ds-sm text-ink-3">
              未找到语义相近的笔记（若刚部署请先在管理后台运行一次「增量补向量」）。
            </p>
            <p v-else class="p-6 text-center text-ds-sm text-ink-3">没有匹配的结果。</p>
          </div>

          <footer class="px-4 py-2 border-t border-line bg-surface-2 flex items-center justify-between text-ds-xs text-ink-3 font-mono">
            <span>↑↓ 选择 · ↵ 打开 · ESC 关闭</span>
            <span>> 命令 · ~ 语义</span>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
