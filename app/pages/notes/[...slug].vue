<script setup lang="ts">
import { Pencil, MoreHorizontal, Link2, FolderTree, FileText, Trash2, Save, X, Tags as TagsIcon, ListTree, Sparkles } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const requestFetch = useRequestFetch()
const { canManage } = useRoles()
const toast = useToast()
const { confirm } = useConfirm()
const { reviewForSlugs } = useSuggestionReview()
const { isImmersive, isWorkbench } = useAppVersion()

const sidebarOpen = useState<boolean>('shell-sidebar-open', () => true)
const sidebarPanel = useState<'tree' | 'domain' | 'tag'>('shell-sidebar-panel', () => 'tree')
const revealSlug = useState<string>('shell-reveal-slug', () => '')
const headerActionsReady = useState<boolean>('shell-header-ready', () => false)

const slug = computed(() => {
  const s = route.params.slug
  return Array.isArray(s) ? s.join('/') : (s ?? '')
})
const encodedSlug = computed(() => slug.value.split('/').map(encodeURIComponent).join('/'))
const encodeSlugPath = (s: string) => s.split('/').map(encodeURIComponent).join('/')

const note = ref<any>(null)
const error = ref<any>(null)
const loadingNext = ref(false)

const loadNote = async () => {
  try {
    note.value = await requestFetch(`/api/notes/${encodedSlug.value}`)
    error.value = null
  } catch (e: any) {
    note.value = null
    error.value = e
  }
}

await loadNote()

const editor = useNoteEditor({
  note,
  slug,
  encodedSlug,
  keepPreviousOnSwitch: () => true,
  canResumeDraft: () => !error.value
})
const {
  editing, draft, saveStatus, savedAt, conflictOpen, draftRestored, busy, isDirty,
  draftStore, restoreDraft, discardRestored, resetForSlug: resetEditorState,
  startEdit, cancelEdit, saveNote, conflictOverwrite, conflictDiscard, conflictCancel
} = editor

const resetForSlug = () => { resetEditorState(); error.value = null }

let revertingRoute = false
watch(slug, async (_next, prev) => {
  if (revertingRoute) { revertingRoute = false; return }
  if (isDirty.value && prev) {
    const ok = await confirm({
      title: '放弃未保存的修改？',
      message: '当前笔记还有未保存的修改。继续切换会先把它们存成本地草稿，重新进入这一篇时可以恢复。',
      detail: `${prev}.md`,
      confirmText: '仍然切换',
      cancelText: '留在这里',
      danger: true
    })
    if (!ok) {
      revertingRoute = true
      await router.replace(`/notes/${encodeSlugPath(prev)}`)
      return
    }
    draftStore.flush(prev, draft.value)
  }
  resetForSlug()
  loadingNext.value = true
  try {
    await loadNote()
  } finally {
    loadingNext.value = false
  }
  if (!error.value) restoreDraft()
})

onBeforeRouteLeave(async () => {
  if (!isDirty.value) return true
  const ok = await confirm({
    title: '放弃未保存的修改？',
    message: '当前笔记还有未保存的修改。离开前会先把它们存成本地草稿，重新进入这篇笔记时可以恢复。',
    detail: `${slug.value}.md`,
    confirmText: '仍然离开',
    cancelText: '留在这里',
    danger: true
  })
  if (!ok) return false
  draftStore.flush(slug.value, draft.value)
  return true
})

if (error.value && !import.meta.client) {
  throw createError({
    statusCode: error.value.statusCode || 500,
    message: error.value.message || '笔记加载失败'
  })
}

const retryLoad = async () => {
  await loadNote()
  if (!error.value) restoreDraft()
}

const removeNote = async () => {
  const ok = await confirm({
    title: '删除笔记',
    message: `确定删除「${note.value?.title}」？此操作不可恢复，对应的 vault 文件会被一并移除。`,
    detail: `${slug.value}.md`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) return
  try {
    await $fetch(`/api/vault/notes/${encodedSlug.value}`, { method: 'DELETE' })
    await refreshNuxtData('vault-tree')
    toast.success('笔记已删除')
    await navigateTo('/notes')
  } catch (e: any) {
    toast.error(e?.data?.message || '删除失败')
  }
}

const menuOpen = ref(false)
const tocOpen = ref(false)
const moreSheetOpen = ref(false)

const menuItems = computed(() => [
  { key: 'copy-link', label: '复制笔记链接', icon: Link2 },
  { key: 'copy-path', label: '复制文件路径', icon: FileText },
  { key: 'reveal', label: '在结构树中定位', icon: FolderTree },
  { key: 'meta', label: '标签与成熟度', icon: TagsIcon, disabled: !canManage.value, reason: canManage.value ? '' : '仅管理员' },
  { key: 'suggest', label: '标签 · 领域自动分配', icon: Sparkles, disabled: !canManage.value, reason: canManage.value ? '' : '仅管理员' },
  { key: '__sep', label: '' },
  { key: 'delete', label: '删除笔记', icon: Trash2, danger: true, disabled: !canManage.value, reason: canManage.value ? '' : '仅管理员' }
])

const moreSheetItems = computed(() => {
  const head = canManage.value ? [{ key: 'edit', label: '编辑笔记', icon: Pencil }] : []
  const mapped: { key: string; label: string; icon?: any; danger?: boolean; disabled?: boolean; hint?: string; divider?: boolean }[] = []
  let pendingDivider = false
  for (const it of menuItems.value) {
    if (it.key === '__sep') { pendingDivider = true; continue }
    mapped.push({
      key: it.key,
      label: it.label,
      icon: it.icon,
      danger: it.danger,
      disabled: it.disabled,
      hint: it.reason,
      divider: pendingDivider || undefined
    })
    pendingDivider = false
  }
  return [...head, ...mapped]
})

const copyText = async (text: string, tip: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(tip)
  } catch {
    toast.warn(`复制失败，请手动选择：${text}`)
  }
}

// 标签与成熟度弹窗
const metaOpen = ref(false)
const metaTags = ref<string[]>([])
const metaMaturity = ref('auto')
const metaSaving = ref(false)
const metaInput = ref('')

const openMeta = () => {
  metaTags.value = (note.value?.tags || [])
    .map((t: any) => t?.tag?.name ?? t)
    .filter((x: any) => typeof x === 'string' && !!x)
  metaMaturity.value = note.value?.maturityExplicit && note.value?.maturity
    ? String(note.value.maturity).toUpperCase()
    : 'auto'
  metaInput.value = ''
  metaOpen.value = true
}

const addMetaTag = () => {
  const t = metaInput.value.trim()
  if (!t) return
  if (metaTags.value.includes(t)) { toast.warn('标签已存在'); return }
  if (metaTags.value.length >= 12) { toast.warn('最多 12 个标签'); return }
  metaTags.value.push(t)
  metaInput.value = ''
}

const removeMetaTag = (t: string) => {
  metaTags.value = metaTags.value.filter((x) => x !== t)
}

const saveMeta = async () => {
  if (!note.value) return
  metaSaving.value = true
  try {
    await $fetch(`/api/vault/notes/${encodedSlug.value}`, {
      method: 'PATCH',
      body: { tags: metaTags.value, maturity: metaMaturity.value === 'auto' ? null : metaMaturity.value }
    })
    metaOpen.value = false
    await loadNote()
    toast.success('已更新标签与成熟度')
  } catch (e: any) {
    toast.error(e?.data?.message || '保存失败')
  } finally {
    metaSaving.value = false
  }
}

const onMenuSelect = async (key: string) => {
  if (key === 'edit') startEdit()
  else if (key === 'copy-link') await copyText(`${location.origin}/notes/${encodedSlug.value}`, '已复制笔记链接')
  else if (key === 'copy-path') await copyText(`${slug.value}.md`, '已复制文件路径')
  else if (key === 'reveal') {
    sidebarPanel.value = 'tree'
    sidebarOpen.value = true
    revealSlug.value = slug.value
    toast.success('已在结构树中定位')
  } else if (key === 'meta') openMeta()
  else if (key === 'suggest') await reviewForSlugs([slug.value])
  else if (key === 'delete') await removeNote()
}

// 快捷键：e 进入编辑，⌘S/Ctrl+S 保存
const onKeydown = (e: KeyboardEvent) => {
  const target = e.target as HTMLElement | null
  const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && editing.value) {
    e.preventDefault()
    void saveNote()
    return
  }
  if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'e' && canManage.value && !editing.value && note.value) {
    e.preventDefault()
    startEdit()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

useHead({
  title: () => (note.value?.title ? `${note.value.title} · 拾光` : '拾光')
})
</script>

<template>
  <div>
    <!-- 手机端顶栏动作插槽（<640px） -->
    <ClientOnly>
      <Teleport v-if="headerActionsReady" to="#shell-header-actions">
        <template v-if="editing">
          <button
            type="button"
            class="h-9 px-2.5 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3"
            :disabled="busy"
            @click="cancelEdit"
          >取消</button>
          <button
            type="button"
            class="h-9 px-3 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] disabled:opacity-50"
            :disabled="busy"
            @click="saveNote()"
          >{{ busy ? '保存中…' : '保存' }}</button>
        </template>
        <template v-else>
          <button
            type="button"
            class="tap-44 w-9 h-9 rounded-ctl flex items-center justify-center text-ink-2 hover:bg-surface-3"
            title="目录与属性"
            aria-label="目录与属性"
            @click="tocOpen = true"
          ><ListTree class="w-4 h-4" /></button>
          <button
            type="button"
            class="tap-44 w-9 h-9 rounded-ctl flex items-center justify-center text-ink-2 hover:bg-surface-3"
            title="更多操作"
            aria-label="更多操作"
            @click="moreSheetOpen = true"
          ><MoreHorizontal class="w-4 h-4" /></button>
        </template>
      </Teleport>
    </ClientOnly>

    <div
      class="mx-auto px-4 sm:px-6"
      :class="[
        isImmersive ? 'max-w-[780px] py-8 sm:py-12' : (isWorkbench ? 'max-w-[1180px] py-5 sm:py-6' : 'max-w-[1060px] py-6 sm:py-8')
      ]"
    >
      <div
        class="grid grid-cols-1"
        :class="isImmersive || editing ? '' : 'xl:grid-cols-[minmax(0,1fr)_236px] xl:gap-8'"
      >
        <!-- 正文/编辑主轴 -->
        <div class="min-w-0 w-full mx-auto" :class="editing ? 'max-w-[960px]' : 'max-w-measure'">
          <!-- 桌面端文档工具条 -->
          <div class="hidden sm:flex items-center justify-end gap-2 mb-4">
            <button
              v-if="note && !editing"
              type="button"
              class="h-9 px-3 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro inline-flex items-center gap-1.5"
              :class="isImmersive ? '' : 'xl:hidden'"
              @click="tocOpen = true"
            ><ListTree class="w-3.5 h-3.5" />目录</button>

            <template v-if="!editing">
              <button
                v-if="canManage"
                type="button"
                class="h-9 px-3 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro inline-flex items-center gap-1.5"
                title="编辑笔记（快捷键 e）"
                @click="startEdit"
              ><Pencil class="w-3.5 h-3.5" />编辑</button>
              <Menu v-model:open="menuOpen" :items="menuItems" @select="onMenuSelect">
                <template #trigger>
                  <button
                    type="button"
                    class="w-9 h-9 rounded-ctl border border-line text-ink-3 hover:text-ink hover:bg-surface-3 transition-colors duration-micro inline-flex items-center justify-center"
                    title="更多操作"
                    aria-label="更多操作"
                  ><MoreHorizontal class="w-4 h-4" /></button>
                </template>
              </Menu>
            </template>

            <template v-else-if="canManage">
              <button
                type="button"
                class="h-9 px-3 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro inline-flex items-center gap-1.5"
                :disabled="busy"
                @click="cancelEdit"
              ><X class="w-3.5 h-3.5" />取消</button>
              <button
                type="button"
                class="h-9 px-3.5 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] transition-opacity duration-micro disabled:opacity-50 inline-flex items-center gap-1.5"
                :disabled="busy"
                title="保存（⌘S / Ctrl+S）"
                @click="saveNote()"
              ><Save class="w-3.5 h-3.5" />{{ busy ? '保存中…' : '保存' }}</button>
            </template>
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
            :chrome="isImmersive ? 'card' : 'plain'"
            :breadcrumb="!isWorkbench"
            @retry-save="saveNote()"
            @retry-load="retryLoad"
            @discard-restored="discardRestored"
            @save="saveNote()"
            @cancel="cancelEdit"
          />
        </div>

        <!-- 宽屏右侧常驻目录轨（沉浸/编辑态隐藏） -->
        <aside v-if="note && !editing && !isImmersive" class="hidden xl:block">
          <TocRail :note="note" :backlinks="note.incoming?.length || 0" />
        </aside>
      </div>
    </div>

    <!-- 标签与成熟度弹窗 -->
    <AppDialog v-model:open="metaOpen" title="标签与成熟度" size="sm">
      <div class="space-y-4">
        <div>
          <span class="block text-ds-xs text-ink-3 mb-1.5">标签（回车添加，最多 12 个）</span>
          <div class="flex flex-wrap gap-1.5 mb-2">
            <span
              v-for="t in metaTags"
              :key="t"
              class="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-line bg-surface-2 text-ds-sm text-ink-2"
            >
              {{ t }}
              <button
                type="button"
                class="text-ink-3 hover:text-danger transition-colors duration-micro"
                :aria-label="`删除标签 ${t}`"
                @click="removeMetaTag(t)"
              ><X class="w-3 h-3" /></button>
            </span>
            <span v-if="!metaTags.length" class="text-ds-sm text-ink-3">（暂无标签）</span>
          </div>
          <input
            v-model="metaInput"
            placeholder="输入标签后回车"
            class="w-full px-3 py-2 rounded-ctl bg-surface-2 border border-line-strong text-ds-sm text-ink placeholder-ink-3 focus:border-[color:var(--accent-60)]"
            @keydown.enter.prevent="addMetaTag"
          />
        </div>

        <div>
          <span class="block text-ds-xs text-ink-3 mb-1.5">成熟度</span>
          <AppSelect
            v-model="metaMaturity"
            :options="[
              { value: 'auto', label: '跟随自动判定（推荐）' },
              { value: 'SEEDLING', label: '幼苗 · 人工锁定' },
              { value: 'GROWING', label: '成长中 · 人工锁定' },
              { value: 'EVERGREEN', label: '常青 · 人工锁定' }
            ]"
          />
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="px-3.5 py-2 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3"
          @click="metaOpen = false"
        >取消</button>
        <button
          type="button"
          class="px-3.5 py-2 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] disabled:opacity-50"
          :disabled="metaSaving"
          @click="saveMeta"
        >{{ metaSaving ? '保存中…' : '保存' }}</button>
      </template>
    </AppDialog>

    <!-- 409 冲突三选一 -->
    <AppDialog v-model:open="conflictOpen" title="内容已被其他位置修改" size="sm">
      <div class="space-y-3">
        <p class="text-ds-sm text-ink-2 leading-summary">
          这篇笔记的磁盘内容在你编辑期间被改过。继续保存会覆盖磁盘上的新版本，请选择怎么处理。
        </p>
        <button
          type="button"
          class="w-full text-left px-3.5 py-2.5 rounded-ctl border border-line hover:bg-surface-3"
          @click="conflictOverwrite"
        >
          <span class="block text-ds-sm font-semibold text-ink">覆盖磁盘</span>
          <span class="block text-ds-xs text-ink-3 mt-0.5 leading-summary">用编辑器里的内容写下磁盘，替换新版本。</span>
        </button>
        <button
          type="button"
          class="w-full text-left px-3.5 py-2.5 rounded-ctl border border-line hover:bg-surface-3"
          @click="conflictDiscard"
        >
          <span class="block text-ds-sm font-semibold text-ink">放弃我的修改</span>
          <span class="block text-ds-xs text-ink-3 mt-0.5 leading-summary">重新读取磁盘最新内容覆盖编辑器，本地修改丢弃。</span>
        </button>
        <button
          type="button"
          class="w-full text-left px-3.5 py-2.5 rounded-ctl border border-line hover:bg-surface-3"
          @click="conflictCancel"
        >
          <span class="block text-ds-sm font-semibold text-ink">取消</span>
          <span class="block text-ds-xs text-ink-3 mt-0.5 leading-summary">留在编辑态，稍后再决定。</span>
        </button>
      </div>
    </AppDialog>

    <!-- 目录抽屉（窄屏 & 沉浸态） -->
    <Sheet v-model:open="tocOpen" title="目录与属性" closable>
      <TocRail v-if="note" :note="note" :backlinks="note.incoming?.length || 0" @navigate="tocOpen = false" />
    </Sheet>

    <!-- 手机端「更多操作」面板 -->
    <ActionSheet
      v-model:open="moreSheetOpen"
      :title="note?.title || '更多操作'"
      :subtitle="slug ? `${slug}.md` : ''"
      :items="moreSheetItems"
      @select="onMenuSelect"
    />
  </div>
</template>
