<script setup lang="ts">
import { Check, LayoutTemplate, AlignLeft, BookOpen, Columns3 } from 'lucide-vue-next'

/**
 * 四选一外观选择器。四个选项都必须在这里出现 —— 少一个，用户就永远切不到那套风格。
 * 图标只区分「结构」：经典模板 / 单列阅读 / 翻开的书 / 三栏工作台。
 *
 * 只保留一种形态：四张带说明的卡片。曾经有一个「紧凑」变体塞在 A 骨架顶栏里，
 * 与旁边的皮肤胶囊（经典 / 流光）并排出现两个「经典」，用户读不出哪个是布局、哪个是配色；
 * 现在四种骨架里都只有账户菜单这一处入口，形式统一、也省掉了顶栏宽度之争。
 */
const { appStyle, appStyleMeta, setAppStyle } = useAppVersion()
const icons: Record<string, any> = {
  classic: LayoutTemplate,
  'v2-minimal': AlignLeft,
  'v2-editorial': BookOpen,
  'v2-workbench': Columns3
}
const onRadioKeydown = (event: KeyboardEvent) => {
  const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="radio"]')]
  if (!buttons.length) return
  const current = buttons.findIndex(button => button.getAttribute('aria-checked') === 'true')
  let next = current
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % buttons.length
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = buttons.length - 1
  else return
  event.preventDefault()
  const style = appStyleMeta[next]?.id
  if (style) void setAppStyle(style)
  buttons[next]?.focus()
}
</script>
<template>
  <div class="app-style-selector" role="radiogroup" aria-label="界面风格" @keydown="onRadioKeydown">
    <button v-for="item in appStyleMeta" :key="item.id" type="button" role="radio" :aria-checked="appStyle === item.id" :tabindex="appStyle === item.id ? 0 : -1" :data-style-option="item.id" :class="['app-style-choice', appStyle === item.id ? 'is-active' : '']" @click="setAppStyle(item.id)">
      <component :is="icons[item.id]" :size="16" />
      <span><b>{{ item.label }}</b><small>{{ item.hint }}</small></span>
      <Check v-if="appStyle === item.id" :size="15" class="choice-check" />
    </button>
  </div>
</template>
<style scoped>
.app-style-selector{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
/* 账户菜单只有 214px 内宽：两列会把 hint 挤成 58px 宽再截断，auto-fit 让它自动落成单列。 */
.app-style-choice{min-height:64px;padding:10px 12px;display:flex;align-items:center;gap:10px;text-align:left;border:1px solid var(--line);border-radius:var(--r-12);background:var(--surface);color:var(--ink-2);transition:background .18s cubic-bezier(.22,1,.36,1),border-color .18s cubic-bezier(.22,1,.36,1),transform .18s cubic-bezier(.22,1,.36,1)}
.app-style-choice:hover{background:var(--surface-2);transform:translateY(-1px)}
.app-style-choice.is-active{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-text)}
.app-style-choice span{min-width:0;display:grid;gap:3px}
.app-style-choice b{font-size:12px}
.app-style-choice small{font-size:10px;line-height:1.35;color:var(--ink-3);white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.choice-check{margin-left:auto;flex:none}
@media(max-width:520px){.app-style-selector{grid-template-columns:1fr}}
</style>
