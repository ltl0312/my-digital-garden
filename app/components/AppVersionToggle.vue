<script setup lang="ts">
import { Layers, Sparkles } from 'lucide-vue-next'

/**
 * 版本切换按钮（单按钮一键切换）
 *
 * 交互约定：
 *   · 点击即切，不做二次确认 —— 但切换前 useAppVersion 会等页面把未落盘草稿刷完，
 *     所以"正在编辑"时点它也不会丢内容（切过去若发现草稿，详情页会自动恢复）。
 *   · 当前版本用文字 + 高亮标出，另一个版本灰着；不依赖颜色单独承载信息（旁边有文字）。
 */
const { appVersion, toggleAppVersion } = useAppVersion()
const label = computed(() => (appVersion.value === 'v2' ? '新版' : '旧版'))
const next = computed(() => (appVersion.value === 'v2' ? '旧版' : '新版'))
</script>

<template>
  <button
    type="button"
    data-app-toggle
    class="app-version-toggle h-9 pl-2 pr-2.5 inline-flex items-center gap-1.5 rounded-pill border border-line bg-surface-2 text-ink-2 hover:text-ink hover:border-line-strong transition-colors duration-micro shrink-0"
    :title="`当前：${label}　点击切换到${next}`"
    :aria-label="`界面版本：${label}，点击切换到${next}`"
    :aria-pressed="appVersion === 'v2'"
    @click="toggleAppVersion()"
  >
    <span class="relative w-4 h-4 inline-flex items-center justify-center">
      <Layers :size="15" :stroke-width="2" />
      <span
        v-if="appVersion === 'v2'"
        class="absolute -right-0.5 -bottom-0.5 w-1.5 h-1.5 rounded-full bg-accent"
      ></span>
    </span>
    <span class="text-ds-xs font-semibold tracking-wide">{{ label }}</span>
    <Sparkles :size="12" class="opacity-45" />
  </button>
</template>
