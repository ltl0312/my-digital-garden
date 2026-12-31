<script setup lang="ts">
import { X } from 'lucide-vue-next'

/**
 * 底部抽屉：外层 Transition 保证离场滑出动画完整播放；接入 useFocusTrap 解决打开不移焦致 Esc 失效。
 */
const props = withDefaults(defineProps<{
  open: boolean
  title?: string
  maxHeight?: string
  closeOnOverlay?: boolean
  closable?: boolean
}>(), {
  title: '',
  maxHeight: '86vh',
  closeOnOverlay: true,
  closable: false
})

const emit = defineEmits<{
  (e: 'update:open', v: boolean): void
  (e: 'close'): void
}>()

const panel = ref<HTMLElement | null>(null)
const titleId = useId()

const close = () => {
  emit('update:open', false)
  emit('close')
}

const onOverlay = () => {
  if (props.closeOnOverlay) close()
}

useFocusTrap(panel, toRef(props, 'open'), { onEscape: close })
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-base ease-dawn"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-micro ease-dawn"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-[1100] flex flex-col justify-end"
      >
        <div
          class="absolute inset-0 bg-[color-mix(in_srgb,var(--ink)_45%,transparent)]"
          aria-hidden="true"
          @click="onOverlay"
        ></div>

        <div
          ref="panel"
          class="sheet-panel relative w-full flex flex-col rounded-t-[24px] border-t border-line bg-surface shadow-ds3 outline-none"
          :style="{ maxHeight }"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="title ? titleId : undefined"
          :aria-label="title ? undefined : '底部操作面板'"
          tabindex="-1"
          data-testid="sheet"
        >
          <div class="pt-3 pb-1 flex justify-center shrink-0">
            <span class="w-10 h-1 rounded-full bg-[var(--line)]" aria-hidden="true"></span>
          </div>

          <header v-if="title || $slots.subtitle" class="px-5 pt-1 pb-3 shrink-0 flex items-start gap-3">
            <div class="min-w-0 flex-1">
              <h2 :id="titleId" class="text-ds-lg font-semibold text-ink leading-title truncate">{{ title }}</h2>
              <slot name="subtitle" />
            </div>
            <button
              v-if="closable"
              type="button"
              class="tap-44 shrink-0 w-9 h-9 -mt-1 rounded-ctl flex items-center justify-center text-ink-3 hover:text-ink hover:bg-surface-3 transition-colors duration-micro"
              aria-label="关闭"
              @click="close"
            >
              <X class="w-4 h-4" />
            </button>
          </header>

          <div class="flex-1 min-h-0 overflow-y-auto px-5">
            <slot />
          </div>

          <div
            v-if="$slots.footer"
            class="shrink-0 px-5 pt-3 border-t border-line"
            style="padding-bottom: calc(18px + env(safe-area-inset-bottom))"
          >
            <slot name="footer" />
          </div>
          <div v-else class="shrink-0" style="height: calc(16px + env(safe-area-inset-bottom))"></div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
