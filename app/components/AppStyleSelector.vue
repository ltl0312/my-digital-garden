<script setup lang="ts">
import { Check, LayoutTemplate, AlignLeft, BookOpen, Columns3 } from 'lucide-vue-next'

/**
 * 四选一外观选择器。四个选项都必须在这里出现 —— 少一个，用户就永远切不到那套风格。
 * 图标只区分「结构」：经典模板 / 单列阅读 / 翻开的书 / 三栏工作台。
 */
const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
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
  <div class="app-style-selector" :class="{ compact: props.compact }" role="radiogroup" aria-label="界面风格" @keydown="onRadioKeydown">
    <button v-for="item in appStyleMeta" :key="item.id" type="button" role="radio" :aria-checked="appStyle === item.id" :tabindex="appStyle === item.id ? 0 : -1" :data-style-option="item.id" :class="['app-style-choice', appStyle === item.id ? 'is-active' : '']" @click="setAppStyle(item.id)">
      <component :is="icons[item.id]" :size="16" />
      <span><b>{{ item.label }}</b><small>{{ item.hint }}</small></span>
      <Check v-if="appStyle === item.id" :size="15" class="choice-check" />
    </button>
  </div>
</template>
<style scoped>
.app-style-selector{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.app-style-selector.compact{display:flex;gap:4px}
.app-style-selector.compact .app-style-choice{min-height:32px;padding:4px 8px;gap:6px;border-radius:8px}
.app-style-selector.compact .app-style-choice span{display:block}
.app-style-selector.compact .app-style-choice small{display:none}
.app-style-selector.compact .app-style-choice b{font-size:11px;white-space:nowrap}
.app-style-selector.compact .choice-check{display:none}
.app-style-choice{min-height:64px;padding:10px 12px;display:flex;align-items:center;gap:10px;text-align:left;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink-2);transition:background .18s cubic-bezier(.22,1,.36,1),border-color .18s cubic-bezier(.22,1,.36,1),transform .18s cubic-bezier(.22,1,.36,1)}
.app-style-choice:hover{background:var(--surface-2);transform:translateY(-1px)}
.app-style-choice.is-active{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-text)}
.app-style-choice span{min-width:0;display:grid;gap:3px}
.app-style-choice b{font-size:12px}
.app-style-choice small{font-size:10px;color:var(--ink-3);white-space:nowrap}
.choice-check{margin-left:auto;flex:none}
@media(max-width:520px){.app-style-selector{grid-template-columns:1fr}}
</style>
