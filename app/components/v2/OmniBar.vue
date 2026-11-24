<script setup lang="ts">
import { Search, CornerDownLeft, FileText, Sparkles, FilePlus2, Sun, Layers, Compass } from 'lucide-vue-next'

/**
 * OmniBar —— V2 的一等检索入口：输入即过滤，回车即打开。
 *
 * 取代 V1 的"提交式搜索"（app/pages/notes/index.vue:28,125 只在 @keyup.enter 提交）：
 *   · 数据来自客户端索引（useSearchIndex，复用 /api/vault/tree 的既有 payload），
 *     键入到列表更新之间没有任何网络往返；
 *   · 索引还没建好时（首屏瞬间）回车退回一次 /api/notes?q=，不阻塞。
 *
 * 键盘：↑/↓ 选择 · Enter 打开 · Esc 收起并归还焦点 · "/" 由外壳聚焦到这里。
 */
const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })

const router = useRouter()
const { query, ensure, ready, loading } = useSearchIndex()
const { toggleSkin } = useSkin()
const { toggleAppVersion, appVersion } = useAppVersion()
const { isDark, toggleTheme } = useTheme()

const term = ref('')
const open = ref(false)
const active = ref(0)
const inputEl = ref<HTMLInputElement | null>(null)

onMounted(() => {
  ensure()
  window.addEventListener('keydown', onGlobalKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey))

/** 外壳与移动端底栏都能把焦点送到这里 */
const focus = () => {
  inputEl.value?.focus()
  inputEl.value?.select()
  open.value = true
}
defineExpose({ focus })

const onGlobalKey = (e: KeyboardEvent) => {
  const tag = (e.target as HTMLElement | null)?.tagName
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable
  if (e.key === '/' && !typing) {
    e.preventDefault()
    focus()
  }
}

const commands = computed(() => [
  { key: 'new', label: '新建笔记', hint: '在根目录创建', icon: FilePlus2, run: () => window.dispatchEvent(new CustomEvent('garden:new-note')) },
  { key: 'browse', label: '分类浏览', hint: '按类型 / 领域 / 成熟度', icon: Compass, run: () => router.push('/browse') },
  { key: 'skin', label: '切换皮肤', hint: '经典 dawn ↔ 流光 aurora', icon: Sparkles, run: () => toggleSkin() },
  { key: 'theme', label: isDark.value ? '切换到亮色' : '切换到暗色', hint: '明暗', icon: Sun, run: () => toggleTheme() },
  { key: 'version', label: appVersion.value === 'v2' ? '切回旧版界面' : '切到新版界面', hint: '版本轴，与皮肤独立', icon: Layers, run: () => toggleAppVersion() }
])

const noteHits = computed(() => (term.value.trim() ? query(term.value, 7) : []))
const cmdHits = computed(() => {
  const q = term.value.trim().toLowerCase()
  if (!q) return commands.value.slice(0, 3)
  return commands.value.filter((c) => c.label.toLowerCase().includes(q) || c.key.includes(q))
})
const totalHits = computed(() => noteHits.value.length + cmdHits.value.length)

watch([term, noteHits], () => { active.value = 0 })
watch(open, (v) => { if (v) ensure() })

const go = (idx: number) => {
  if (idx < noteHits.value.length) {
    const hit = noteHits.value[idx]
    if (!hit) return
    open.value = false
    term.value = ''
    // 预取：点开之前就把数据拿到手，详情页首帧不再空等
    router.push(`/notes/${hit.slug.split('/').map(encodeURIComponent).join('/')}`)
    return
  }
  const cmd = cmdHits.value[idx - noteHits.value.length]
  if (!cmd) return
  open.value = false
  cmd.run()
}

const onEnter = async () => {
  if (totalHits.value) {
    go(Math.min(active.value, totalHits.value - 1))
    return
  }
  const q = term.value.trim()
  if (!q) return
  // 索引未就绪：退回一次接口搜索（行为与 V1 等价，只是不用手动按两次键）
  open.value = false
  await router.push({ path: '/notes', query: { q } })
}

const move = (delta: number) => {
  if (!totalHits.value) return
  active.value = (active.value + delta + totalHits.value) % totalHits.value
}

const onBlur = () => { setTimeout(() => { open.value = false }, 120) }
</script>

<template>
  <div class="omnibar relative flex-1 min-w-0" :class="props.compact ? 'max-w-none' : 'max-w-[640px]'">
    <div
      class="flex items-center gap-2 h-9 px-2.5 rounded-pill border bg-surface-2 transition-shadow duration-micro"
      :class="open ? 'border-[color:var(--accent-45)] shadow-[0_0_0_3px_var(--accent-soft)]' : 'border-line'"
    >
      <Search :size="15" class="text-ink-3 shrink-0" />
      <input
        ref="inputEl"
        v-model="term"
        data-omnibar-input
        type="text"
        inputmode="search"
        autocomplete="off"
        spellcheck="false"
        placeholder="搜索笔记，或输入命令…"
        class="flex-1 min-w-0 bg-transparent text-ds-sm text-ink placeholder-ink-3 outline-none"
        @focus="open = true"
        @blur="onBlur"
        @keydown.enter.prevent="onEnter"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.esc.prevent="open = false; inputEl?.blur()"
      />
      <kbd v-if="!term" class="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded border border-line text-2xs text-ink-3 font-mono shrink-0">/</kbd>
      <CornerDownLeft v-if="term" :size="13" class="text-ink-3 shrink-0" />
    </div>

    <Transition name="omni-pop">
      <div
        v-if="open && (term || true)"
        data-omnibar-panel
        class="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-card border border-line bg-surface shadow-ds3 overflow-y-auto max-h-[min(70vh,520px)] overscroll-contain"
      >
        <div v-if="loading && !ready" class="px-3 py-2.5 text-ds-xs text-ink-3">索引准备中…</div>

        <ul v-if="noteHits.length" class="py-1" role="listbox" aria-label="笔记结果">
          <li v-for="(hit, i) in noteHits" :key="hit.slug">
            <button
              type="button"
              role="option"
              :aria-selected="active === i"
              class="w-full text-left px-3 py-2 flex items-start gap-2.5 transition-colors duration-micro"
              :class="active === i ? 'bg-[var(--accent-soft)]' : 'hover:bg-surface-2'"
              @mousedown.prevent
              @mouseenter="active = i"
              @click="go(i)"
            >
              <FileText :size="14" class="mt-0.5 text-ink-3 shrink-0" />
              <span class="min-w-0">
                <span class="block text-ds-sm text-ink truncate">{{ hit.title }}</span>
                <span class="block text-2xs text-ink-3 font-mono truncate">{{ hit.dir || '根目录' }}</span>
              </span>
            </button>
          </li>
        </ul>

        <div v-if="noteHits.length && cmdHits.length" class="h-px bg-line mx-2"></div>

        <ul v-if="cmdHits.length" class="py-1" aria-label="命令">
          <li v-for="(cmd, i) in cmdHits" :key="cmd.key">
            <button
              type="button"
              class="w-full text-left px-3 py-2 flex items-center gap-2.5 transition-colors duration-micro"
              :class="active === noteHits.length + i ? 'bg-[var(--accent-soft)]' : 'hover:bg-surface-2'"
              @mousedown.prevent
              @mouseenter="active = noteHits.length + i"
              @click="go(noteHits.length + i)"
            >
              <component :is="cmd.icon" :size="14" class="text-ink-3 shrink-0" />
              <span class="text-ds-sm text-ink">{{ cmd.label }}</span>
              <span class="ml-auto text-2xs text-ink-3 truncate">{{ cmd.hint }}</span>
            </button>
          </li>
        </ul>

        <div v-if="term && !totalHits && !loading" class="px-3 py-3 text-ds-xs text-ink-3">
          没有命中；回车在全文里搜「{{ term.trim() }}」
        </div>

        <div class="sticky bottom-0 flex items-center gap-3 px-3 py-1.5 border-t border-line bg-surface-2 text-2xs text-ink-3">
          <span>↑↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span>
          <span class="ml-auto font-mono">/</span>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.omni-pop-enter-active, .omni-pop-leave-active { transition: opacity 120ms var(--ease), transform 120ms var(--ease); }
.omni-pop-enter-from, .omni-pop-leave-to { opacity: 0; transform: translateY(-4px); }
</style>
