import type { ComputedRef, Ref } from 'vue'

/**
 * 笔记详情页的**编辑状态机**：正文渲染之外的一切「写」行为都收在这里。
 *
 * 为什么单独一份：A/B/C 三套详情壳的排版完全不同，但「进编辑 → 防抖落草稿 → PUT →
 * 409 冲突三选一 → 换篇/换壳/关标签页时保住草稿」这套语义必须逐字一致 —— 三份拷贝
 * 一定会漂移，而漂移的代价是用户的输入被悄悄丢掉，这是最不可接受的一类 bug。
 *
 * 调用方（页面）只负责：取数、路由拦截、以及把返回的 ref 交给自己的壳。
 * 壳（V2NoteDetail / 未来的 B、C）只负责排版，不碰这里的状态。
 */
export type SaveStatus = 'idle' | 'saving' | 'queued' | 'saved' | 'timeout' | 'conflict'

export interface UseNoteEditorOptions {
  note: Ref<any>
  slug: ComputedRef<string>
  encodedSlug: ComputedRef<string>
  /** 换篇/复位时是否保留上一屏正文（V2 骨架用；Classic 保持「清空 → 等 → 出现」） */
  keepPreviousOnSwitch?: () => boolean
  /** 是否允许「挂载即恢复草稿」的补挂（原实现限定 V2：换壳会整棵重挂而 slug 不变） */
  canResumeDraft?: () => boolean
}

const SAVE_TIMEOUT_MS = 15_000

export function useNoteEditor(opts: UseNoteEditorOptions) {
  const { note, slug, encodedSlug } = opts
  const toast = useToast()
  const { confirm } = useConfirm()
  const requestFetch = useRequestFetch()
  const draftStore = useDraft()

  const editing = ref(false)
  const draft = ref('')
  const saveStatus = ref<SaveStatus>('idle')
  /** 最近一次成功写入的时刻：响应的 updatedAt，拿不到就用本地时刻 */
  const savedAt = ref('')
  /** 409 三选一对话框 */
  const conflictOpen = ref(false)
  /** 顶部「已恢复上次未保存的编辑」提示 */
  const draftRestored = ref(false)
  const busy = computed(() => saveStatus.value === 'saving')

  // 编辑态同步到全局：手机端底栏在编辑态需让位给编辑动作（详情页的动作已搬到顶栏）
  const editorOpen = useState<boolean>('shell-editor-open', () => false)
  watch(editing, (v) => { editorOpen.value = v }, { immediate: true })
  onBeforeUnmount(() => { editorOpen.value = false })

  /** 只算「编辑态 + 与正文不同」：退出编辑后 draft 仍留着最后内容，那不算未保存 */
  const isDirty = computed(() => editing.value && draft.value !== (note.value?.content ?? ''))

  // 编辑态底部/页脚的字数与预估阅读时长
  const draftChars = computed(() => draft.value.replace(/\s/g, '').length)
  const draftMinutes = computed(() => Math.max(1, Math.round(draft.value.length / 400)))

  /** 恢复本地草稿：命中且与正文不同才恢复，并直接进编辑态（只恢复不编辑等于没恢复） */
  const restoreDraft = (): boolean => {
    if (!note.value) return false
    const rec = draftStore.read(slug.value)
    if (!rec) return false
    if (rec.content === (note.value.content ?? '')) { draftStore.clear(slug.value); return false }
    draft.value = rec.content
    editing.value = true
    draftRestored.value = true
    return true
  }

  // 骨架切换会让页面组件整棵重挂，slug 却没变 —— watch(slug) 不会触发，草稿于是恢复不了。
  // 这里在挂载时补一次，并且如果这一刻正文还没回来（客户端重挂会重新取一次），等它回来再补。
  const resumeDraftIfAny = () => {
    if (!(opts.canResumeDraft?.() ?? true)) return
    if (editing.value || draftRestored.value || !note.value) return
    const stashed = draftStore.take(slug.value)
    if (stashed != null) {
      draft.value = stashed
      editing.value = true
      draftRestored.value = true
      return
    }
    restoreDraft()
  }

  /** 顶部提示条上的「丢弃」：清 key、回到磁盘正文、退出编辑态 */
  const discardRestored = () => {
    draftStore.clear(slug.value)
    draft.value = note.value?.content ?? ''
    editing.value = false
    draftRestored.value = false
    saveStatus.value = 'idle'
  }

  /** 切篇 / 重试前的状态复位：旧状态、旧草稿提示一律不带进下一篇 */
  const resetForSlug = () => {
    editing.value = false
    draft.value = ''
    draftRestored.value = false
    conflictOpen.value = false
    saveStatus.value = 'idle'
    savedAt.value = ''
    // V2 换篇保留上一屏正文：清空只会让阅读区整块空白闪一下
    if (!(opts.keepPreviousOnSwitch?.() ?? false)) note.value = null
  }

  const startEdit = () => {
    draftRestored.value = false
    // 有本地草稿就先恢复：直接覆盖成磁盘正文等于悄悄丢掉上次的输入
    if (restoreDraft()) return
    draft.value = note.value?.content || ''
    editing.value = true
  }

  const cancelEdit = async () => {
    if (isDirty.value) {
      const ok = await confirm({
        title: '放弃未保存的修改？',
        message: '这次修改还没有保存，放弃后无法找回（这篇笔记的本地草稿也会一并清除）。',
        detail: `${slug.value}.md`,
        confirmText: '放弃修改',
        cancelText: '继续编辑',
        danger: true
      })
      if (!ok) return
    }
    draftStore.clear(slug.value)
    draft.value = note.value?.content ?? ''
    draftRestored.value = false
    editing.value = false
    saveStatus.value = 'idle'
  }

  // ── 保存：一次 PUT 定输赢 ─────────────────────────────────────
  // 服务端在内容没变时本来就会跳过重渲染（不写库、updatedAt 不变），所以不做轮询：
  // 15s 只用于兜住真的挂死的请求。
  let saveAbort: AbortController | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  const isAbortError = (e: any) => e?.name === 'AbortError' || e?.cause?.name === 'AbortError'
  const isConflictError = (e: any) => {
    const status = e?.statusCode ?? e?.status ?? e?.response?.status
    const code = e?.data?.code ?? e?.response?._data?.code
    return status === 409 && code === 'NOTE_CONFLICT'
  }

  /** 入库滞后时补取一次（**一次性**，不是轮询）：补不到就停在 queued —— 文件已在 vault 里 */
  const settleQueued = () => {
    if (settleTimer) clearTimeout(settleTimer)
    const atSlug = encodedSlug.value
    settleTimer = setTimeout(async () => {
      settleTimer = null
      try {
        const fresh = await requestFetch<any>(`/api/notes/${atSlug}`)
        if (!fresh || encodedSlug.value !== atSlug) return
        if (fresh.content !== (note.value?.content ?? '')) return
        note.value = fresh
        savedAt.value = typeof fresh.updatedAt === 'string' ? fresh.updatedAt : savedAt.value
        saveStatus.value = 'saved'
      } catch { /* 入库慢不代表写失败：保持 queued 文案，不打扰用户 */ }
    }, 1200)
  }

  /** 写入成功后的本地收敛：细节交给服务端返回的 version/updatedAt，不再靠轮询猜 */
  const applySaved = (res: any) => {
    const at = typeof res?.updatedAt === 'string' ? res.updatedAt : new Date().toISOString()
    // 服务端回了 version 或 updatedAt（或显式 synced）才算「已入库」；只回 {ok:true} 说明
    // 文件写完了、watcher 还没跟上 —— 那是 queued，不是失败
    const synced = !!res && (res.version !== undefined || res.updatedAt !== undefined || res.synced === true)
    note.value = {
      ...note.value,
      content: draft.value,
      updatedAt: at,
      ...(res?.version !== undefined ? { version: res.version } : {})
    }
    savedAt.value = at
    draftStore.clear(slug.value)
    draftRestored.value = false
    editing.value = false
    saveStatus.value = synced ? 'saved' : 'queued'
    toast.success(synced ? '已保存' : '已写入 vault，等待入库')
    if (!synced) settleQueued()
  }

  const saveNote = async (o: { forceOverwrite?: boolean } = {}) => {
    if (!note.value) return
    // 空保存短路：内容没变就不发请求（服务端也会跳过重渲染，请求本身就是噪声）
    if (!o.forceOverwrite && draft.value === (note.value.content ?? '')) {
      toast.success('内容无变更')
      saveStatus.value = 'idle'
      return
    }

    saveAbort?.abort()
    const ctrl = new AbortController()
    saveAbort = ctrl
    const timer = setTimeout(() => ctrl.abort(), SAVE_TIMEOUT_MS)
    saveStatus.value = 'saving'
    try {
      // baseVersion = 详情响应里的 version；拿不到就不带（服务端按无版本处理，保持兼容）
      const base = o.forceOverwrite ? undefined : note.value?.version
      const res = await $fetch<any>(`/api/vault/notes/${encodedSlug.value}`, {
        method: 'PUT',
        body: base === undefined || base === null
          ? { content: draft.value }
          : { content: draft.value, baseVersion: base },
        signal: ctrl.signal
      })
      applySaved(res)
    } catch (e: any) {
      if (isAbortError(e)) {
        // 超时不是「肯定没写进去」：请求可能已到服务端，所以给「重试」而不是「重新加载」
        saveStatus.value = 'timeout'
        toast.error('写入超时，可重试')
        return
      }
      if (isConflictError(e)) {
        saveStatus.value = 'conflict'
        conflictOpen.value = true
        return
      }
      saveStatus.value = 'idle'
      toast.error(e?.data?.message || '保存失败')
    } finally {
      clearTimeout(timer)
      if (saveAbort === ctrl) saveAbort = null
    }
  }

  // ── 409：覆盖磁盘 / 放弃我的修改 / 取消 ──────────────────────
  const conflictOverwrite = async () => {
    conflictOpen.value = false
    await saveNote({ forceOverwrite: true })
    if (saveStatus.value !== 'saved' && saveStatus.value !== 'queued') return
    // 覆盖成功后必须把 baseVersion 重新对齐，否则下一次保存还拿旧版本再撞一次 409
    if (note.value?.version !== undefined) return
    try {
      const fresh = await requestFetch<any>(`/api/notes/${encodedSlug.value}`)
      if (fresh && note.value) {
        // 只取 version：正文以刚写下去的内容为准，不能被滞后的 DB 结果倒灌
        note.value = { ...note.value, version: fresh.version }
      }
    } catch { /* 拿不到就等下次进页面再对齐 */ }
  }

  const conflictDiscard = async () => {
    conflictOpen.value = false
    try {
      const fresh = await requestFetch<any>(`/api/notes/${encodedSlug.value}`)
      note.value = fresh
      draft.value = fresh?.content ?? ''
    } catch (e: any) {
      toast.error(e?.data?.message || '重新读取失败')
      return
    }
    draftStore.clear(slug.value)
    draftRestored.value = false
    saveStatus.value = 'idle'
    toast.warn('已放弃本地修改，载入磁盘最新内容')
  }

  // 取消：什么都不动 —— 保持编辑态、保住草稿，状态条停在 conflict 提醒用户还有冲突未决
  const conflictCancel = () => { conflictOpen.value = false }

  /** 把内存里的未保存内容落草稿（换壳 / 换篇 / 离开页面 / 关标签页都走这里） */
  const flushDraft = (stash = false) => {
    if (!isDirty.value) return
    draftStore.flush(slug.value, draft.value)
    if (stash) draftStore.stash(slug.value, draft.value)
  }

  // ── 草稿落盘（800ms 防抖在 useDraft 里） ─────────────────────
  // 只在编辑态写：非编辑态下 draft 是上一次编辑的残留，写下去会把磁盘上的真草稿覆盖成旧内容
  watch(draft, (v) => {
    if (!editing.value) return
    if (v === (note.value?.content ?? '')) return
    draftStore.write(slug.value, v)
  }, { flush: 'post' })

  // ── 浏览器级离开拦截（client-only） ──────────────────────────
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!isDirty.value) return
    // 兜住最后 <800ms 的输入：用户可能马上选「离开」
    draftStore.flush(slug.value, draft.value)
    e.preventDefault()
    e.returnValue = ''
  }

  onMounted(() => {
    window.addEventListener('beforeunload', onBeforeUnload)
    // 进页面即恢复：SSR 首帧只有正文，本地草稿只能在客户端读
    if (note.value) restoreDraft()
  })

  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', onBeforeUnload)
    if (settleTimer) clearTimeout(settleTimer)
    saveAbort?.abort()
    // 跳到别的页面（不是切篇）：草稿只活在内存里，先落盘再走
    if (isDirty.value) draftStore.flush(slug.value, draft.value)
  })

  // 版本切换前把自己手上的未保存内容落盘（useAppVersion 会 await 所有注册者），
  // 内存里也留一份：新骨架挂载时按 slug 取，不依赖 localStorage 与登录身份的时序。
  onBeforeUnmount(registerVersionFlusher(() => flushDraft(true)))

  // 换壳会让页面组件整棵重挂、slug 不变：正文回来那一刻补一次草稿恢复
  watch(note, (v) => { if (v) resumeDraftIfAny() })

  return {
    editing, draft, saveStatus, savedAt, conflictOpen, draftRestored, busy, isDirty,
    draftChars, draftMinutes, draftStore,
    restoreDraft, resumeDraftIfAny, discardRestored, resetForSlug, startEdit, cancelEdit,
    saveNote, conflictOverwrite, conflictDiscard, conflictCancel, flushDraft
  }
}
