<script setup lang="ts">
import { Check, ChevronDown, LayoutPanelLeft } from 'lucide-vue-next'

/**
 * 常驻模式下拉框（经典 / 极简 / 工作台）—— 四套骨架共用的唯一模式入口。
 *
 * 为什么是下拉框而不是并排的分段控件：顶栏宽度不够时，分段控件会把第一项挤出可视区
 * （A 骨架曾经只剩「B · 沉浸 / C · 工作台」两项，用户切走就回不去），而「界面风格」与
 * 「界面主题（皮肤）」两段并排时又各有一个「经典」，读不出哪个是布局、哪个是配色。
 * 下拉框只占一颗胶囊的宽度，当前值写在按钮上，反而更可读。
 *
 * 沉浸不在这里 —— 它是单独一颗开关按钮（ImmersiveToggle），因为沉浸是「叠在当前模式
 * 上的一次性视图」，不是第四种常驻模式。
 */
const { baseStyleMeta, baseStyle, setAppStyle } = useAppVersion()

const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
const currentLabel = computed(() => baseStyleMeta.find(item => item.id === baseStyle.value)?.label ?? '经典')

const close = () => { open.value = false }
const pick = (id: string) => {
  close()
  trigger.value?.focus()
  void setAppStyle(id as Parameters<typeof setAppStyle>[0])
}

const onDocPointer = (e: MouseEvent) => {
  if (!open.value) return
  if (!(e.target as HTMLElement | null)?.closest('[data-style-menu]')) close()
}
const onDocKeydown = (e: KeyboardEvent) => {
  if (!open.value) return
  if (e.key === 'Escape') {
    e.stopPropagation()
    close()
    trigger.value?.focus()
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const items = Array.from(listEl.value?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
    if (!items.length) return
    e.preventDefault()
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    const step = e.key === 'ArrowDown' ? 1 : -1
    items[i < 0 ? 0 : (i + step + items.length) % items.length]?.focus()
  }
}

watch(open, async (v) => {
  if (!v) return
  await nextTick()
  listEl.value?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]')?.focus()
    || listEl.value?.querySelector<HTMLButtonElement>('[role="option"]')?.focus()
})

onMounted(() => {
  document.addEventListener('click', onDocPointer)
  document.addEventListener('keydown', onDocKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocPointer)
  document.removeEventListener('keydown', onDocKeydown)
})
</script>

<template>
  <div class="app-style-menu relative shrink-0" data-style-menu>
    <button
      ref="trigger"
      type="button"
      class="app-style-trigger h-9 pl-2 pr-1.5 inline-flex items-center gap-1.5 rounded-pill border border-line bg-surface-2 text-ink-2 hover:text-ink hover:border-line-strong transition-colors duration-micro"
      :aria-expanded="open"
      aria-haspopup="listbox"
      aria-label="切换界面模式"
      :title="`当前模式：${currentLabel}　点击切换`"
      data-style-menu-trigger
      @click.stop="open = !open"
    >
      <LayoutPanelLeft :size="15" class="opacity-70" />
      <span class="text-ds-sm font-semibold whitespace-nowrap">{{ currentLabel }}</span>
      <ChevronDown :size="13" class="text-ink-3 transition-transform duration-micro" :class="open ? 'rotate-180' : ''" />
    </button>

    <div
      v-if="open"
      ref="listEl"
      class="app-style-pop absolute right-0 mt-2 w-52 rounded-card bg-surface border border-line shadow-ds3 p-1 z-50"
      role="listbox"
      aria-label="界面模式"
    >
      <button
        v-for="item in baseStyleMeta"
        :key="item.id"
        type="button"
        role="option"
        :aria-selected="baseStyle === item.id"
        :data-style-option="item.id"
        class="app-style-option w-full text-left px-2.5 py-2 rounded-ctl flex items-start gap-2 hover:bg-surface-2"
        :class="baseStyle === item.id ? 'is-active' : ''"
        @click="pick(item.id)"
      >
        <span class="flex-1 min-w-0">
          <span class="block text-ds-sm font-semibold text-ink">{{ item.label }}</span>
          <span class="block text-ds-xs text-ink-3 leading-snug">{{ item.hint }}</span>
        </span>
        <Check v-if="baseStyle === item.id" :size="14" class="mt-0.5 text-accent shrink-0" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.app-style-trigger:focus-visible,
.app-style-option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.app-style-option.is-active {
  background: var(--accent-10);
}
</style>
