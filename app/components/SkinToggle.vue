<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { SKIN_GROUP_LABEL, SKIN_META, type SkinGroup } from '#shared/skins'
import { useSkin } from '~/composables/useSkin'

// 皮肤切换器（顶栏 ≥1024 可见的弹层）。
//
// 为什么从"分段胶囊"改成"单按钮 + 弹层"：胶囊把每个选项都摊在顶栏上，
// 2 项时是优点（1 击到达、无遮蔽），10 项时顶栏直接溢出——每项 40~56px，
// 10 项 ≈ 520px，和搜索框抢位置。弹层只有触发按钮占位，选项数量与顶栏宽度解耦。
//
// 保留 class `skin-toggle`：`AppShellMinimal.vue` 的窄屏隐藏规则按这个类名命中。
// 状态单源仍是 useSkin 的 useState（首帧由 nuxt.config 的内联脚本先上色，
// 这里挂载后对齐，两边都从 shared/skins.ts 读同一份白名单）。
const { skin, setSkin } = useSkin()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)

const current = computed(() => SKIN_META.find((m) => m.id === skin.value) ?? SKIN_META[0]!)

const groups = computed(() => {
  const order: SkinGroup[] = ['classic', 'themed']
  return order
    .map((g) => ({ key: g, label: SKIN_GROUP_LABEL[g], items: SKIN_META.filter((m) => m.group === g) }))
    .filter((g) => g.items.length > 0)
})

const focusFirst = async () => {
  await nextTick()
  panel.value?.querySelector<HTMLButtonElement>('[role="radio"]')?.focus()
}

const toggle = () => {
  open.value = !open.value
  if (open.value) void focusFirst()
}

const close = (returnFocus = true) => {
  open.value = false
  if (returnFocus) trigger.value?.focus()
}

const pick = (id: (typeof SKIN_META)[number]['id']) => {
  setSkin(id)
  close()
}

// 点面板外关闭。用 pointerdown 而不是 click：click 会在"按下时面板还在、
// 松开前已被别的 handler 关掉"的边界上丢事件，pointerdown 只发生一次。
const onDocPointerDown = (e: PointerEvent) => {
  if (!open.value) return
  const t = e.target as Node | null
  if (t && root.value?.contains(t)) return
  close(false)
}

const onKeydown = (e: KeyboardEvent) => {
  if (!open.value) return
  if (e.key === 'Escape') {
    e.preventDefault()
    close()
    return
  }
  // 选项间用方向键走：弹层被 Esc 关掉之后不该逼用户回去按 Tab
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    const items = Array.from(panel.value?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])
    if (items.length === 0) return
    e.preventDefault()
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
    const next = i < 0 ? 0 : (i + step + items.length) % items.length
    items[next]?.focus()
  }
}

onBeforeUnmount(() => {
  if (typeof document === 'undefined') return
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onKeydown)
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onKeydown)
})
</script>

<template>
  <div ref="root" class="skin-toggle relative shrink-0">
    <button
      ref="trigger"
      type="button"
      class="flex items-center gap-1.5 h-8 pl-2.5 pr-2 rounded-full border border-line bg-surface-2 text-ds-xs font-semibold text-ink-2 hover:text-ink hover:bg-surface-3 transition-colors duration-micro"
      :aria-expanded="open"
      aria-haspopup="true"
      :title="`界面主题 · ${current.label}（${current.hint}）`"
      @click="toggle"
    >
      <span aria-hidden="true" class="w-2 h-2 rounded-full bg-accent" />
      <span class="whitespace-nowrap">{{ current.label }}</span>
      <svg
        class="w-3 h-3 transition-transform duration-micro"
        :class="open ? 'rotate-180' : ''"
        viewBox="0 0 12 12"
        fill="none"
        aria-hidden="true"
      >
        <path d="M3 4.75 6 7.75l3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <Transition
      enter-active-class="transition duration-micro ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      leave-active-class="transition duration-micro ease-in"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="open"
        ref="panel"
        class="absolute right-0 top-[calc(100%+6px)] z-50 w-[236px] rounded-xl border border-line bg-surface shadow-ds2 p-1.5"
        role="radiogroup"
        aria-label="界面主题（皮肤）"
      >
        <template v-for="g in groups" :key="g.key">
          <p class="px-2 pt-1.5 pb-1 text-ds-xs font-mono uppercase tracking-[0.14em] text-ink-3">
            {{ g.label }}
          </p>
          <button
            v-for="item in g.items"
            :key="item.id"
            type="button"
            role="radio"
            :aria-checked="skin === item.id"
            class="w-full flex items-center gap-2 px-2 h-8 rounded-lg text-left transition-colors duration-micro"
            :class="skin === item.id
              ? 'bg-accent-soft text-accent-text'
              : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
            @click="pick(item.id)"
          >
            <span class="w-3.5 shrink-0 flex items-center justify-center">
              <svg v-if="skin === item.id" class="w-3 h-3" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M2.5 6.4 4.9 8.8 9.5 3.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
            <span class="text-ds-xs font-semibold whitespace-nowrap">{{ item.label }}</span>
            <span class="text-ds-xs text-ink-3 truncate">{{ item.hint }}</span>
          </button>
        </template>
      </div>
    </Transition>
  </div>
</template>
