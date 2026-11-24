<script setup lang="ts">
/**
 * 拾光标：透明底的单色 SVG 标记（两片叶 + 茎 + 一点光）。
 *
 * 为什么不用 `<Sprout>` + 实心色块：色块是「应用图标」的画法，
 * 放进 rail / 顶栏会和周围的线性图标打架，而且换成皮肤（aurora）后
 * 色块永远是同一块饱和色。这里改成纯图形、`currentColor` 描线，
 * 由使用处的文字色决定颜色，深浅两套主题都自然。
 *
 * favicon 用同一份路径（`public/favicon.svg`），只是把 currentColor 换成固定暖色。
 */
withDefaults(defineProps<{ size?: number }>(), { size: 24 })
</script>

<template>
  <svg
    class="garden-mark"
    :width="size"
    :height="size"
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M32 55V35" stroke="currentColor" stroke-width="6.5" stroke-linecap="round" />
    <path d="M32 40C22.6 40 14.5 31.9 14.5 22.5 23.9 22.5 32 30.6 32 40Z" fill="currentColor" />
    <path d="M32 34.5C41.4 34.5 49.5 26.4 49.5 17 40.1 17 32 25.1 32 34.5Z" fill="currentColor" />
    <circle cx="46.5" cy="8.5" r="4.4" fill="currentColor" opacity="0.55" />
  </svg>
</template>

<style scoped>
.garden-mark { display: block; flex: none; }
</style>
