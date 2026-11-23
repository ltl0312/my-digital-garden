<script setup lang="ts">
import { SKIN_META, useSkin } from '~/composables/useSkin'

// 皮肤切换器（顶栏 ≥1024 的分段胶囊）。
//
// 为什么不做成"点一下轮换"的单按钮：两套皮肤是**并列的等价选项**，不是开关。
// 分段控件把"当前是哪一个 / 另一个叫什么"同时摊开，1 击即可到达任一皮肤，
// 且不会像轮换按钮那样在只有两项时退化成"猜下一个是什么"。
//
// 视觉状态由 `html[data-skin="aurora"]` 的 CSS 与这里的 :class 共同决定；
// aria 状态由 useSkin 的单源 state 决定 —— 首帧两者可能差一帧（内联脚本已上色、
// state 还在默认值），但 aria 只影响读屏，不会造成可见的闪烁。
const { skin, setSkin } = useSkin()
</script>

<template>
  <div
    class="inline-flex items-center gap-0.5 p-0.5 rounded-full border border-line bg-surface-2 shrink-0"
    role="radiogroup"
    aria-label="界面主题（皮肤）"
  >
    <button
      v-for="item in SKIN_META"
      :key="item.id"
      type="button"
      role="radio"
      :aria-checked="skin === item.id"
      :title="`${item.label}主题 · ${item.hint}`"
      class="px-2.5 h-7 rounded-full text-ds-xs font-semibold whitespace-nowrap transition-colors duration-micro"
      :class="skin === item.id
        ? 'bg-surface text-accent-text shadow-ds1'
        : 'text-ink-3 hover:text-ink hover:bg-surface-3'"
      @click="setSkin(item.id)"
    >
      {{ item.label }}
    </button>
  </div>
</template>
