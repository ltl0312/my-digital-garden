<script setup lang="ts">
/**
 * 统一布局根：单一响应式 AppShell + 顶层单实例全局浮层。
 * 不再用 KeepAlive 缓存 4 套独立外壳，杜绝失活态快捷键冲突与多倍并发接口请求。
 */
const { appStyle, layoutMode, isImmersive } = useAppVersion()
const { tree, reloadTree } = useFacets()
const { createAndOpen } = useCreateNote()
const { open: suggestReviewOpen, onlyIds: suggestReviewOnlyIds } = useSuggestionReview()

const commandOpen = useState<boolean>('shell-command-open', () => false)
const newNoteOpen = useState<boolean>('shell-new-note-open', () => false)
const newNoteDir = useState<string>('shell-new-note-dir', () => '')
const newFolderOpen = useState<boolean>('shell-new-folder-open', () => false)
const newFolderDir = useState<string>('shell-new-folder-dir', () => '')

const newTitle = ref('')
const newSubmitting = ref(false)

watch(newNoteOpen, (v) => {
  if (v) newTitle.value = ''
})

const submitNewNote = async () => {
  const title = newTitle.value.trim()
  if (!title || newSubmitting.value) return
  newSubmitting.value = true
  try {
    newNoteOpen.value = false
    await createAndOpen(newNoteDir.value || '', title)
  } finally {
    newSubmitting.value = false
  }
}

const onSuggestApplied = async () => {
  await refreshNuxtData(['vault-tree', 'sidebar-tags', 'overview', 'notes-recent'])
}

useHead({
  htmlAttrs: {
    'data-style': appStyle,
    'data-layout': layoutMode,
    'data-immersive': computed(() => (isImmersive.value ? '1' : '0')),
    'data-app': 'v2'
  }
})
</script>

<template>
  <ShellAppShell>
    <slot />
  </ShellAppShell>

  <!-- 全局单实例浮层：全应用仅挂载一份 -->
  <ClientOnly>
    <CommandCenter v-model:open="commandOpen" />
    <NoteActionSheet />
    <SuggestionReviewDialog
      :open="suggestReviewOpen"
      :only-ids="suggestReviewOnlyIds"
      @update:open="(v: boolean) => suggestReviewOpen = v"
      @applied="onSuggestApplied"
    />
    <ImportDialog />
    <NewFolderDialog
      v-model:open="newFolderOpen"
      :tree="(tree as any)?.tree || []"
      :default-parent="newFolderDir"
      @created="() => { void reloadTree() }"
    />
    <AppDialog v-model:open="newNoteOpen" title="新建笔记" size="sm">
      <div class="space-y-3">
        <p v-if="newNoteDir" class="text-ds-xs font-mono text-ink-3 truncate">目录：{{ newNoteDir }}</p>
        <label class="block">
          <span class="block text-ds-xs text-ink-3 mb-1.5">笔记标题</span>
          <input
            v-model="newTitle"
            data-v2-new-note-input
            placeholder="如：Rust 所有权模型"
            class="w-full px-3 py-2 rounded-ctl bg-surface-2 border border-line-strong text-ds-sm text-ink placeholder-ink-3 focus:border-[color:var(--accent-60)]"
            @keyup.enter="submitNewNote"
          />
        </label>
      </div>
      <template #footer>
        <button
          type="button"
          class="px-3.5 py-2 rounded-ctl text-ds-sm border border-line text-ink-2 hover:bg-surface-3"
          @click="newNoteOpen = false"
        >取消</button>
        <button
          type="button"
          class="px-3.5 py-2 rounded-ctl text-ds-sm font-semibold bg-accent text-[var(--accent-ink)] disabled:opacity-45"
          :disabled="!newTitle.trim() || newSubmitting"
          @click="submitNewNote"
        >{{ newSubmitting ? '创建中…' : '创建并打开' }}</button>
      </template>
    </AppDialog>
    <ToastHost />
    <ConfirmHost />
  </ClientOnly>
</template>
