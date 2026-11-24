<script setup lang="ts">
import { Maximize2, Minimize2 } from 'lucide-vue-next'

/**
 * 沉浸开关（进 / 出）。
 *
 * 语义：沉浸不是第四种常驻模式，而是叠在「经典 / 极简 / 工作台」之上的一次性视图。
 * 进入时记住当前离线在哪个模式（`baseStyle`），再点一次原路返回 —— 所以从工作台进沉浸、
 * 退出后仍然回到工作台，不会掉到某个默认骨架里。
 *
 * 按钮本身用 aria-pressed 表达状态；标签随状态变化，不靠颜色单独承载信息。
 */
const { isImmersive, baseStyle, baseStyleMeta, toggleImmersive } = useAppVersion()

const baseLabel = computed(() => baseStyleMeta.find(item => item.id === baseStyle.value)?.label ?? '经典')
const label = computed(() => isImmersive.value ? `退出沉浸（回到${baseLabel.value}）` : '进入沉浸模式')
</script>

<template>
  <button
    type="button"
    class="app-immersive h-9 px-2 inline-flex items-center gap-1.5 rounded-pill border transition-colors duration-micro shrink-0"
    :class="isImmersive
      ? 'border-[color:var(--accent-40)] bg-[var(--accent-10)] text-[var(--accent-text)]'
      : 'border-line bg-surface-2 text-ink-2 hover:text-ink hover:border-line-strong'"
    :aria-pressed="isImmersive"
    :aria-label="label"
    :title="label"
    data-immersive-toggle
    @click.stop="toggleImmersive()"
  >
    <Minimize2 v-if="isImmersive" :size="15" />
    <Maximize2 v-else :size="15" />
    <span class="text-ds-xs font-semibold whitespace-nowrap">{{ isImmersive ? '退出沉浸' : '沉浸' }}</span>
  </button>
</template>

<style scoped>
.app-immersive:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
