<script setup lang="ts">
import { X } from 'lucide-vue-next'

/**
 * 通用对话框：支持唯一 aria-labelledby、Focus Trap、关闭归还焦点、可配置 z-index 层级。
 */
const props = withDefaults(defineProps<{
  open: boolean
  title: string
  size?: 'sm' | 'md' | 'lg'
  closeOnOverlay?: boolean
  closable?: boolean
  zClass?: string
}>(), {
  size: 'md',
  closeOnOverlay: true,
  closable: true,
  zClass: 'z-[1200]'
})

const emit = defineEmits<{
  (e: 'update:open', v: boolean): void
  (e: 'close'): void
}>()

const card = ref<HTMLElement | null>(null)
const titleId = useId()

const close = () => {
  emit('update:open', false)
  emit('close')
}

const onOverlay = () => {
  if (props.closeOnOverlay) close()
}

useFocusTrap(card, toRef(props, 'open'), { onEscape: close })

const widthOf = computed(() => {
  if (props.size === 'sm') return 'sm:max-w-[420px]'
  if (props.size === 'lg') return 'sm:max-w-[720px]'
  return 'sm:max-w-[560px]'
})
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-micro ease-dawn"
      enter-from-class="opacity-0"
      leave-active-class="transition duration-micro ease-dawn"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 flex items-end sm:items-center justify-center sm:p-6 bg-[color-mix(in_srgb,var(--ink)_38%,transparent)]"
        :class="zClass"
        @click.self="onOverlay"
      >
        <div
          ref="card"
          class="relative w-full flex flex-col max-h-[92vh] sm:max-h-[86vh] border-t sm:border border-line bg-surface shadow-ds3 outline-none rounded-t-[24px] sm:rounded-t-[var(--r-20)] sm:rounded-b-[var(--r-20)]"
          :class="widthOf"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          tabindex="-1"
          data-dialog-card
          data-testid="app-dialog"
        >
          <div class="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
            <span class="w-10 h-1 rounded-full bg-[var(--line)]" aria-hidden="true"></span>
          </div>

          <header class="px-5 sm:px-6 pt-3 sm:pt-5 pb-3 border-b border-line shrink-0">
            <h2 :id="titleId" class="text-ds-lg font-semibold text-ink pr-10 leading-title">{{ title }}</h2>
            <slot name="subtitle" />
          </header>

          <button
            v-if="closable"
            class="modal-x tap-44"
            type="button"
            aria-label="关闭对话框"
            @click="close"
          >
            <X class="w-4 h-4" />
          </button>

          <div class="px-5 sm:px-6 py-4 flex-1 min-h-0 overflow-y-auto">
            <slot />
          </div>

          <footer
            v-if="$slots.footer"
            class="px-5 sm:px-6 pt-4 border-t border-line flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0 [&>*]:w-full sm:[&>*]:w-auto"
            style="padding-bottom: calc(1rem + env(safe-area-inset-bottom, 0px))"
          >
            <slot name="footer" />
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
