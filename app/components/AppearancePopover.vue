<script setup lang="ts">
import { Check, Maximize2, Minimize2, Moon, Palette, Sun } from 'lucide-vue-next'
import { SKIN_GROUP_LABEL, SKIN_META, type SkinGroup } from '#shared/skins'
import { LAYOUT_MODE_META, type LayoutMode } from '~/utils/layoutMode'

/**
 * 统一外观中心（桌面端下拉弹层 / 移动端 Sheet 复用同一份内容）：
 * 收口「布局模式 + 沉浸开关 + 明暗 + 10 套皮肤」，替代原先散落且硬编码 aurora↔dawn 的多个入口。
 */
const { baseStyle, isImmersive, setAppStyle, toggleImmersive } = useAppVersion()
const { skin, setSkin } = useSkin()
const { isDark, toggleTheme } = useTheme()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)

const currentSkin = computed(() => SKIN_META.find((m) => m.id === skin.value) ?? SKIN_META[0]!)
const currentLayout = computed(() =>
  LAYOUT_MODE_META.find((m) => m.legacyStyle === baseStyle.value) ?? LAYOUT_MODE_META[0]!
)

const skinGroups = computed(() =>
  (['classic', 'themed'] as SkinGroup[])
    .map((key) => ({ key, label: SKIN_GROUP_LABEL[key], items: SKIN_META.filter((m) => m.group === key) }))
    .filter((g) => g.items.length > 0)
)

const close = (returnFocus = false) => {
  open.value = false
  if (returnFocus) nextTick(() => trigger.value?.focus())
}

const pickMode = (m: LayoutMode) => {
  const target = LAYOUT_MODE_META.find((item) => item.mode === m)
  if (target) void setAppStyle(target.legacyStyle)
}

const onDocPointerDown = (e: PointerEvent) => {
  if (!open.value) return
  const t = e.target as Node | null
  if (t && root.value?.contains(t)) return
  close(false)
}

const onDocKeydown = (e: KeyboardEvent) => {
  if (!open.value || e.key !== 'Escape') return
  e.preventDefault()
  e.stopPropagation()
  close(true)
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onDocKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onDocKeydown)
})
</script>

<template>
  <div ref="root" class="skin-toggle relative shrink-0" data-appearance-menu>
    <button
      ref="trigger"
      type="button"
      class="h-9 px-2.5 inline-flex items-center gap-1.5 rounded-ctl border border-line bg-surface-2 text-ink-2 hover:text-ink hover:border-line-strong transition-colors duration-micro"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-label="`外观设置：${currentLayout.label} · ${currentSkin.label}`"
      :title="`外观：${currentLayout.label} · ${currentSkin.label}（${currentSkin.hint}）`"
      data-appearance-trigger
      @click="open = !open"
    >
      <Palette :size="15" class="text-accent-text shrink-0" />
      <span class="hidden lg:inline text-ds-xs font-semibold whitespace-nowrap">{{ currentSkin.label }}</span>
      <span class="hidden xl:inline text-ds-xs text-ink-3 whitespace-nowrap">· {{ currentLayout.label }}</span>
    </button>

    <Transition
      enter-active-class="transition duration-micro ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      leave-active-class="transition duration-micro ease-in"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="open"
        role="dialog"
        aria-label="外观设置"
        class="fixed sm:absolute right-3 sm:right-0 top-[calc(var(--header-h)+6px)] sm:top-[calc(100%+6px)] z-50 w-[min(320px,calc(100vw-24px))] max-h-[min(78vh,540px)] overflow-y-auto rounded-card border border-line bg-surface shadow-ds3 p-3 space-y-3"
      >
        <!-- 1. 布局模式 -->
        <div>
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-ds-xs font-semibold text-ink-3">布局模式</span>
            <button
              type="button"
              class="h-7 px-2 rounded-ctl border text-ds-xs font-medium inline-flex items-center gap-1 transition-colors duration-micro"
              :class="isImmersive
                ? 'border-[color:var(--accent-40)] bg-accent-soft text-accent-text'
                : 'border-line bg-surface-2 text-ink-2 hover:text-ink'"
              :aria-pressed="isImmersive"
              data-immersive-toggle
              @click="toggleImmersive()"
            >
              <Minimize2 v-if="isImmersive" :size="12" />
              <Maximize2 v-else :size="12" />
              {{ isImmersive ? '退出沉浸' : '沉浸专注' }}
            </button>
          </div>
          <div class="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="布局模式">
            <button
              v-for="item in LAYOUT_MODE_META"
              :key="item.mode"
              type="button"
              role="radio"
              :aria-checked="!isImmersive && baseStyle === item.legacyStyle"
              :data-style-option="item.legacyStyle"
              class="px-2 py-2 rounded-ctl border text-center transition-colors duration-micro"
              :class="!isImmersive && baseStyle === item.legacyStyle
                ? 'border-[color:var(--accent-40)] bg-accent-soft text-accent-text font-semibold'
                : 'border-line bg-surface-2 text-ink-2 hover:text-ink hover:bg-surface-3'"
              @click="pickMode(item.mode)"
            >
              <span class="block text-ds-xs whitespace-nowrap">{{ item.label }}</span>
            </button>
          </div>
        </div>

        <!-- 2. 明暗 -->
        <div class="flex items-center justify-between pt-2 border-t border-line">
          <span class="text-ds-xs font-semibold text-ink-3">明暗模式</span>
          <div class="inline-flex items-center rounded-ctl border border-line bg-surface-2 p-0.5" role="group" aria-label="明暗切换">
            <button
              type="button"
              class="h-7 px-2.5 rounded-xs text-ds-xs inline-flex items-center gap-1 transition-colors duration-micro"
              :class="!isDark ? 'bg-accent text-[var(--accent-ink)] font-semibold' : 'text-ink-2 hover:text-ink'"
              :aria-pressed="!isDark"
              @click="isDark && toggleTheme()"
            ><Sun :size="13" />亮色</button>
            <button
              type="button"
              class="h-7 px-2.5 rounded-xs text-ds-xs inline-flex items-center gap-1 transition-colors duration-micro"
              :class="isDark ? 'bg-accent text-[var(--accent-ink)] font-semibold' : 'text-ink-2 hover:text-ink'"
              :aria-pressed="isDark"
              @click="!isDark && toggleTheme()"
            ><Moon :size="13" />暗色</button>
          </div>
        </div>

        <!-- 3. 10 套皮肤 -->
        <div class="pt-2 border-t border-line space-y-2" role="radiogroup" aria-label="界面主题（皮肤）">
          <template v-for="g in skinGroups" :key="g.key">
            <p class="text-ds-xs font-mono uppercase tracking-[0.12em] text-ink-3">{{ g.label }}</p>
            <div class="grid grid-cols-2 gap-1.5">
              <button
                v-for="item in g.items"
                :key="item.id"
                type="button"
                role="radio"
                :aria-checked="skin === item.id"
                class="flex items-center gap-1.5 px-2.5 py-2 rounded-ctl border text-left transition-colors duration-micro"
                :class="skin === item.id
                  ? 'border-[color:var(--accent-40)] bg-accent-soft text-accent-text'
                  : 'border-line bg-surface-2 text-ink-2 hover:text-ink hover:bg-surface-3'"
                @click="setSkin(item.id)"
              >
                <Check v-if="skin === item.id" :size="12" class="shrink-0" />
                <span class="min-w-0 flex-1">
                  <span class="block text-ds-xs font-semibold truncate">{{ item.label }}</span>
                  <span class="block text-2xs text-ink-3 truncate">{{ item.hint }}</span>
                </span>
              </button>
            </div>
          </template>
        </div>
      </div>
    </Transition>
  </div>
</template>
