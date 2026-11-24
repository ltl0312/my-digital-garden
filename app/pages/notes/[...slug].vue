<script setup lang="ts">
import { Pencil, MoreHorizontal, Link2, FolderTree, FileText, Trash2, Save, X, Info, History, Tags as TagsIcon, ListTree, Sparkles } from 'lucide-vue-next'

const route = useRoute()
const { canManage } = useRoles()
const toast = useToast()
const { confirm } = useConfirm()
// 「标签 · 领域自动分配」：统一入口（分片提交 + 生成后打开审核面板并只看这一篇）
const { reviewForSlugs } = useSuggestionReview()

// 「在结构树中定位」所需的跨组件状态（spec 5.4）
const sidebarOpen = useState<boolean>('shell-sidebar-open', () => true)
const sidebarPanel = useState<'tree' | 'domain' | 'tag'>('shell-sidebar-panel', () => 'tree')
const revealSlug = useState<string>('shell-reveal-slug', () => '')

// catch-all 路由下 params.slug 为数组，join 还原多级 slug
const slug = computed(() => {
  const s = route.params.slug
  return Array.isArray(s) ? s.join('/') : (s ?? '')
})

// 逐段编码（保留 / 为路径分隔符；整体 encodeURIComponent 会生成 %2F 导致路由失配 404）
const encodedSlug = computed(() => slug.value.split('/').map(encodeURIComponent).join('/'))

const requestFetch = useRequestFetch()
const router = useRouter()
const note = ref<any>(null)
const error = ref<any>(null)

// ── V2 专属行为（V1 分支逐字不变）─────────────────────────────
// 换篇时保留上一屏正文，另给一条 2px 进度条：V1 是"清空 → 等 → 出现"（整块空白闪），
// V2 是"旧正文留着 → 新正文原地换掉"。只在 isV2 时生效。
const { isV2, isMinimal, isEditorial, isWorkbench } = useAppVersion()
const loadingNext = ref(false)

const loadNote = async () => {
  try {
    note.value = await requestFetch(`/api/notes/${encodedSlug.value}`)
    error.value = null
  } catch (e: any) {
    // 失败必须连正文一起清掉：留着上一篇会让用户以为「已经切过去了」，
    // 静默展示另一篇笔记比报错严重得多（旧实现只设 error，模板没有 error 分支）。
    note.value = null
    error.value = e
  }
}

// SSR 初始数据
await loadNote()

// ── 编辑状态机 ────────────────────────────────────────────────
// 一次 PUT 定输赢、防抖落草稿、409 三选一、换壳/换篇保住输入 —— 全部收在 useNoteEditor，
// 页面只保留「取数 + 路由拦截 + 把 ref 交给当前壳」。A/B/C 共用这一份语义。
const editor = useNoteEditor({
  note,
  slug,
  encodedSlug,
  keepPreviousOnSwitch: () => isV2.value,
  canResumeDraft: () => !error.value
})
const {
  editing, draft, saveStatus, savedAt, conflictOpen, draftRestored, busy, isDirty,
  draftChars, draftMinutes, draftStore,
  restoreDraft, discardRestored, resetForSlug: resetEditorState, startEdit, cancelEdit, saveNote,
  conflictOverwrite, conflictDiscard, conflictCancel
} = editor

const encodeSlugPath = (s: string) => s.split('/').map(encodeURIComponent).join('/')

/** 切篇 / 重试前的复位：编辑器状态（含 V2 保留上一屏正文的策略）+ 页内错误态 */
const resetForSlug = () => { resetEditorState(); error.value = null }

// 路由回退会让 slug 再变一次；用这个标志跳过一次守卫，
// 免得拿撤销后的路由再问用户一遍「要不要放弃」。
let revertingRoute = false

// 侧边栏跳转另一篇笔记时（组件实例复用），slug 变化立即重取（手动模式，不依赖 useAsyncData 语义）。
// 切换前必须拦一次：草稿是「这一篇」的，静默丢弃正是原来最伤的那种丢失。
watch(slug, async (_next, prev) => {
  if (revertingRoute) { revertingRoute = false; return }
  if (isDirty.value && prev) {
    const ok = await confirm({
      title: '放弃未保存的修改？',
      message: '当前笔记还有未保存的修改。继续切换会先把它们存成本地草稿，重新进入这一篇时才能恢复。',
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
    // 确认切换：先把草稿落盘（不是删掉），回头再进来还能恢复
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

// SSR 首次加载失败仍走整页错误页；客户端换篇失败走页内错误态 + 重试，
// 否则一次网络抖动就得整页刷新
if (error.value && !import.meta.client) {
  throw createError({
    statusCode: error.value.statusCode || 500,
    message: error.value.message || '笔记加载失败'
  })
}

/** 页内错误态的重试：只重取当前这篇，不动其它状态 */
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

// 「更多操作」菜单（spec 5.4：标题右侧不再是点了没反应的图标按钮）
const menuOpen = ref(false)

// ── 移动端两种浮层（交付物第 04 / 19 屏）──────────────────────
// 目录：<1280 右侧栏不显示，目录此前在手机与平板上**完全不可见**（功能丢失），
// 现由底部抽屉承载 —— 内容仍是同一个 TocRail 组件，不另起一份实现。
const tocOpen = ref(false)
// 更多操作：手机端顶栏空间有限，用贴底面板承载（桌面端仍是页内下拉菜单）
const moreSheetOpen = ref(false)
const headerActionsReady = useState<boolean>('shell-header-ready', () => false)

const menuItems = computed(() => [
  { key: 'copy-link', label: '复制笔记链接', icon: Link2 },
  { key: 'copy-path', label: '复制文件路径', icon: FileText },
  { key: 'reveal', label: '在结构树中定位', icon: FolderTree },
  { key: 'meta', label: '标签与成熟度', icon: TagsIcon },
  {
    key: 'suggest',
    label: '标签 · 领域自动分配',
    icon: Sparkles,
    disabled: !canManage.value,
    reason: canManage.value ? '' : '仅管理员'
  },
  { key: '__sep', label: '' },
  {
    key: 'delete',
    label: '删除笔记',
    icon: Trash2,
    danger: true,
    disabled: !canManage.value,
    reason: canManage.value ? '' : '仅管理员'
  }
])

/** 手机端「更多」面板的条目（交付物第 19 屏）：在既有菜单前插入「编辑笔记」。
 *  手机端页内操作行已隐藏、编辑入口必须搬到这里，否则会丢功能。 */
const moreSheetItems = computed(() => {
  const head = canManage.value ? [{ key: 'edit', label: '编辑笔记', icon: Pencil }] : []
  return [...head, ...menuItems.value]
})

const copyText = async (text: string, tip: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(tip)
  } catch {
    toast.warn(`复制失败，请手动选择：${text}`)
  }
}

// ── 标签与成熟度编辑（元数据可视化管理）──
// frontmatter 显式写 maturity 会被当作人工指定、永不自动升档，所以这里提供
// 「跟随自动判定」选项（= 删除 frontmatter 的 maturity 行）。
const metaOpen = ref(false)
const metaTags = ref<string[]>([])
const metaMaturity = ref('auto') // 'auto' = 不写 maturity（走自动判定）
const metaSaving = ref(false)
const metaInput = ref('')

const openMeta = () => {
  metaTags.value = (note.value?.tags || [])
    .map((t: any) => t?.tag?.name ?? t)
    .filter((x: any) => typeof x === 'string' && !!x)
  // 关键：DB 里的 maturity 是「判定/人工」的最终结果，不能直接当人工值回显 ——
  // 否则自动判定出的 SEEDLING 会被当成人工锁定，保存时又写回 frontmatter、再次锁死。
  // maturityExplicit（服务端读原文件判定）为 true 才回显具体档位。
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
  metaTags.value = metaTags.value.filter(x => x !== t)
}

const saveMeta = async () => {
  if (!note.value) return
  metaSaving.value = true
  try {
    await $fetch(`/api/vault/notes/${encodedSlug.value}`, {
      method: 'PATCH',
      body: {
        tags: metaTags.value,
        maturity: metaMaturity.value === 'auto' ? null : metaMaturity.value
      }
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
  if (key === 'edit') {
    // 手机端「更多」面板里的编辑入口（桌面端没有这一项，编辑是独立按钮）
    startEdit()
  } else if (key === 'copy-link') {
    await copyText(`${location.origin}/notes/${encodedSlug.value}`, '已复制笔记链接')
  } else if (key === 'copy-path') {
    await copyText(`${slug.value}.md`, '已复制文件路径')
  } else if (key === 'reveal') {
    sidebarPanel.value = 'tree'
    sidebarOpen.value = true
    revealSlug.value = slug.value
    toast.success('已在结构树中定位')
  } else if (key === 'meta') {
    openMeta()
  } else if (key === 'suggest') {
    // 对这一篇重新判定标签与领域 → 生成待审 → 打开审核面板并只看这一篇
    await reviewForSlugs([slug.value])
  } else if (key === 'delete') {
    await removeNote()
  }
}

useHead({
  title: note.value?.title ? `${note.value.title} · 拾光` : '拾光'
})
</script>

<template>
  <div>
    <!-- 顶栏动作（手机 <640，交付物第 04 / 05 屏）：Teleport 到布局顶栏的插槽。
         等布局挂载完成后再渲染 —— 目标节点不在 DOM 时 Vue 会告警并丢弃内容。 -->
    <ClientOnly v-if="!isV2">
      <Teleport v-if="headerActionsReady" to="#shell-header-actions">
        <template v-if="editing">
          <button
            class="h-[34px] px-2.5 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro"
            :disabled="busy"
            @click="cancelEdit"
          >取消</button>
          <button
            class="h-[34px] px-3 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] transition-opacity duration-micro disabled:opacity-50"
            :disabled="busy"
            @click="saveNote()"
          >{{ busy ? '保存中…' : '保存' }}</button>
        </template>
        <template v-else>
          <button
            class="w-[38px] h-[38px] rounded-ctl flex items-center justify-center text-ink-2 hover:bg-surface-3 transition-colors duration-micro"
            title="目录与属性"
            aria-label="目录与属性"
            @click="tocOpen = true"
          ><ListTree class="w-4 h-4" /></button>
          <button
            class="w-[38px] h-[38px] rounded-ctl flex items-center justify-center text-ink-2 hover:bg-surface-3 transition-colors duration-micro"
            title="更多操作"
            aria-label="更多操作"
            @click="moreSheetOpen = true"
          ><MoreHorizontal class="w-4 h-4" /></button>
        </template>
      </Teleport>
    </ClientOnly>

    <!-- 方案 A（v2-minimal）：单一居中阅读列 720px，大纲/属性走按需抽屉。
         动作条在列内（文档工具条），所以上面那个 Teleport 槽位在 A 下不渲染。 -->
    <V2NoteDetail
      v-if="isMinimal"
      v-model:draft="draft"
      :note="note"
      :error="error"
      :editing="editing"
      :draft-restored="draftRestored"
      :save-status="saveStatus"
      :saved-at="savedAt"
      :loading-next="loadingNext"
      :busy="busy"
      :can-manage="canManage"
      :menu-items="menuItems"
      :backlinks="note?.incoming?.length || 0"
      @edit="startEdit"
      @cancel="cancelEdit"
      @save="saveNote()"
      @retry-save="saveNote()"
      @retry-load="retryLoad"
      @discard-restored="discardRestored"
      @outline="tocOpen = true"
      @select="onMenuSelect"
    />

    <!-- 方案 B（v2-editorial）：篇头 → 元信息 → 正文同轴；目录是篇头下方的内联折叠块 -->
    <EditorialNote
      v-else-if="isEditorial"
      v-model:draft="draft"
      :note="note"
      :error="error"
      :editing="editing"
      :draft-restored="draftRestored"
      :save-status="saveStatus"
      :saved-at="savedAt"
      :loading-next="loadingNext"
      :busy="busy"
      :can-manage="canManage"
      :menu-items="menuItems"
      :backlinks="note?.incoming?.length || 0"
      @edit="startEdit"
      @cancel="cancelEdit"
      @save="saveNote()"
      @retry-save="saveNote()"
      @retry-load="retryLoad"
      @discard-restored="discardRestored"
      @select="onMenuSelect"
    />

    <!-- 方案 C（v2-workbench）：右栏紧凑预览，列表由骨架持有（中栏），这里只管这一篇 -->
    <WorkbenchNote
      v-else-if="isWorkbench"
      v-model:draft="draft"
      :note="note"
      :error="error"
      :editing="editing"
      :draft-restored="draftRestored"
      :save-status="saveStatus"
      :saved-at="savedAt"
      :loading-next="loadingNext"
      :busy="busy"
      :can-manage="canManage"
      :menu-items="menuItems"
      :backlinks="note?.incoming?.length || 0"
      @edit="startEdit"
      @cancel="cancelEdit"
      @save="saveNote()"
      @retry-save="saveNote()"
      @retry-load="retryLoad"
      @discard-restored="discardRestored"
      @outline="tocOpen = true"
      @select="onMenuSelect"
    />

    <div v-else class="mx-auto px-4 sm:px-6 py-6 sm:py-8" :class="isWorkbench ? 'max-w-[1240px]' : 'max-w-[1060px]'">
    <div class="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_236px] xl:gap-8">
      <!-- 正文列：始终在可用宽度里居中。此前是 xl:mx-0，工作台三栏下正文紧贴中栏、
           右侧留一大片空白（用户实测反馈「右边全空，左边排满」）。 -->
      <div class="min-w-0 max-w-measure w-full mx-auto">
        <!-- 操作行（≥640）：目录 + 编辑 / 更多操作。
             <1280 右侧栏不显示，目录改由底部抽屉承载，所以这里补一个「目录」入口 ——
             此前 <1280 时目录在手机与平板上完全不可见（功能丢失）。
             手机端整行隐藏：动作已搬到顶栏插槽，拇指区不放这些。 -->
        <div class="hidden sm:flex items-center justify-end gap-2 mb-4">
          <button
            v-if="note && !editing"
            class="xl:hidden px-3 py-1.5 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro inline-flex items-center gap-1.5"
            @click="tocOpen = true"
          ><ListTree class="w-3.5 h-3.5" />目录</button>
          <template v-if="canManage">
          <template v-if="!editing">
            <button
              class="px-3 py-1.5 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro inline-flex items-center gap-1.5"
              @click="startEdit"
            ><Pencil class="w-3.5 h-3.5" />编辑</button>
            <Menu v-model:open="menuOpen" :items="menuItems" @select="onMenuSelect">
              <template #trigger>
                <button
                  class="w-9 h-9 rounded-ctl border border-line text-ink-3 hover:text-ink hover:bg-surface-3 transition-colors duration-micro inline-flex items-center justify-center"
                  title="更多操作"
                  aria-label="更多操作"
                ><MoreHorizontal class="w-4 h-4" /></button>
              </template>
            </Menu>
          </template>
          <template v-else>
            <button
              class="px-3 py-1.5 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro inline-flex items-center gap-1.5"
              :disabled="busy"
              @click="cancelEdit"
            ><X class="w-3.5 h-3.5" />取消</button>
            <button
              class="px-3 py-1.5 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] transition-opacity duration-micro disabled:opacity-50 inline-flex items-center gap-1.5"
              :disabled="busy"
              @click="saveNote()"
            ><Save class="w-3.5 h-3.5" />{{ busy ? '保存中…' : '保存' }}</button>
            </template>
          </template>
        </div>

        <!-- 恢复本地草稿（进页面 / 点编辑时命中未保存草稿才有） -->
        <div
          v-if="draftRestored"
          class="mb-4 px-3.5 py-2.5 rounded-card border border-[color:var(--accent-40)] bg-surface-2 flex items-center gap-2"
        >
          <History class="w-4 h-4 text-accent-text shrink-0" />
          <p class="flex-1 text-ds-sm text-ink-2 leading-summary">已恢复上次未保存的编辑</p>
          <button
            type="button"
            class="shrink-0 h-[26px] px-2 rounded-xs text-ds-xs border border-line text-ink-3 hover:text-ink hover:bg-surface-3 transition-colors duration-micro"
            @click="discardRestored"
          >丢弃</button>
        </div>

        <!-- 编辑态警示条（spec 5.4） -->
        <div
          v-if="editing"
          class="mb-4 px-3.5 py-2.5 rounded-card border border-line bg-surface-2 flex items-start gap-2"
        >
          <Info class="w-4 h-4 mt-0.5 text-accent-text shrink-0" />
          <p class="text-ds-sm text-ink-2 leading-summary">
            编辑的是 vault 中的 Markdown 源文件，<b class="font-semibold">保存后写入磁盘，watcher 自动同步入库</b>；同步完成前列表与统计可能短暂滞后。
          </p>
        </div>

        <!-- V2 换篇进度：旧正文不撤，只在顶部给一条 2px 指示 -->
        <div
          v-if="loadingNext"
          data-v2-progress
          class="sticky top-0 z-20 mb-2 h-[2px] overflow-hidden rounded-full bg-[var(--accent-soft)]"
        >
          <div class="h-full w-1/3 bg-accent v2-progress-bar"></div>
        </div>

        <!-- 保存状态条：一行的位置说清「写没写进去、要不要重试、是不是被别处改过」 -->
        <SaveState
          v-if="editing || saveStatus !== 'idle'"
          :status="saveStatus"
          :saved-at="savedAt"
          class="mb-4"
          @retry="saveNote()"
        />

        <!-- 取数失败：先给错误态，绝不能退回上一篇正文（那会让用户以为切换成功了） -->
        <EmptyState
          v-if="error && !editing"
          variant="error"
          title="笔记加载失败"
          :reason="error?.data?.message || error?.message || '网络或服务端异常，未能取到这篇笔记。'"
          @retry="retryLoad"
        />

        <ArticleReader v-else-if="note && !editing" :note="note" />

        <div v-else-if="editing">
          <textarea
            v-model="draft"
            class="w-full h-[62vh] p-4 rounded-card bg-surface-2 border border-line-strong font-mono text-ds-sm leading-prose text-ink focus:border-[color:var(--accent-60)] resize-y transition-colors duration-micro"
            spellcheck="false"
          ></textarea>
          <div class="mt-2 flex items-center justify-between text-ds-xs text-ink-3 font-mono">
            <span>{{ draftChars }} 字</span>
            <span>预计 {{ draftMinutes }} 分钟</span>
          </div>
        </div>
      </div>

      <!-- 右侧目录栏（≥1280 常驻；<1280 隐藏并并入正文顶部） -->
      <div v-if="note && !editing" class="hidden xl:block">
        <TocRail :note="note" :backlinks="note.incoming?.length || 0" />
      </div>
    </div>
    </div>

    <!-- 标签与成熟度编辑（「更多操作 → 标签与成熟度」） -->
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
            class="w-full px-3 py-2 rounded-ctl bg-surface-2 border border-line-strong text-ds-sm text-ink placeholder-ink-3 focus:border-[color:var(--accent-60)] transition-colors duration-micro"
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
          <p class="mt-1.5 text-ds-xs text-ink-3 leading-summary">
            frontmatter 写了 maturity 会被视为人工指定、永不自动升档；选「跟随自动判定」即删除该行。
            自动升档条件 —— 成长中：正文 ≥400 字且章节区块 ≥3 个；常青：五个标准区块齐全 +
            正文 ≥800 字且含代码块/表格 ≥2 个 + 被其他笔记 [[链接]] ≥2 次 + 创建满 14 天。
          </p>
        </div>
      </div>
      <template #footer>
        <button
          class="px-3.5 py-2 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3 transition-colors duration-micro"
          @click="metaOpen = false"
        >取消</button>
        <button
          class="px-3.5 py-2 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] transition-opacity duration-micro disabled:opacity-50"
          :disabled="metaSaving"
          @click="saveMeta"
        >{{ metaSaving ? '保存中…' : '保存' }}</button>
      </template>
    </AppDialog>

    <!-- 409 三选一：覆盖 / 放弃 / 取消。三个后果差别极大，所以每个选项都带一句后果说明，
         而不是「确定 / 取消」这种要靠用户猜的出口。 -->
    <AppDialog v-model:open="conflictOpen" title="内容已被其他位置修改" size="sm">
      <div class="space-y-3">
        <p class="text-ds-sm text-ink-2 leading-summary">
          这篇笔记的磁盘内容在你编辑期间被改过。继续保存会覆盖磁盘上的新版本，请选择怎么处理。
        </p>
        <button
          type="button"
          class="w-full text-left px-3.5 py-2.5 rounded-ctl border border-line hover:bg-surface-3 transition-colors duration-micro"
          @click="conflictOverwrite"
        >
          <span class="block text-ds-sm font-semibold text-ink">覆盖磁盘</span>
          <span class="block text-ds-xs text-ink-3 mt-0.5 leading-summary">用编辑器里的内容写下磁盘，磁盘上的新版本会被替换。</span>
        </button>
        <button
          type="button"
          class="w-full text-left px-3.5 py-2.5 rounded-ctl border border-line hover:bg-surface-3 transition-colors duration-micro"
          @click="conflictDiscard"
        >
          <span class="block text-ds-sm font-semibold text-ink">放弃我的修改</span>
          <span class="block text-ds-xs text-ink-3 mt-0.5 leading-summary">重新读取磁盘最新内容覆盖编辑器，本地修改丢弃。</span>
        </button>
        <button
          type="button"
          class="w-full text-left px-3.5 py-2.5 rounded-ctl border border-line hover:bg-surface-3 transition-colors duration-micro"
          @click="conflictCancel"
        >
          <span class="block text-ds-sm font-semibold text-ink">取消</span>
          <span class="block text-ds-xs text-ink-3 mt-0.5 leading-summary">保持编辑态和草稿不动，稍后再决定。</span>
        </button>
      </div>
    </AppDialog>

    <!-- 目录与属性（<1280，交付物第 04 屏）：内容仍是同一个 TocRail 组件，
         底部抽屉只是它在窄屏下的载体 —— 未新增任何目录/属性信息 -->
    <Sheet v-model:open="tocOpen" title="目录与属性" closable>
      <TocRail v-if="note" :note="note" :backlinks="note.incoming?.length || 0" variant="sheet" />
    </Sheet>

    <!-- 更多操作（手机 <640，交付物第 19 屏）：与桌面下拉菜单共用同一份 menuItems -->
    <ActionSheet
      v-model:open="moreSheetOpen"
      :items="moreSheetItems"
      :title="note?.title || ''"
      subtitle="更多操作"
      @select="onMenuSelect"
    />
  </div>
</template>
