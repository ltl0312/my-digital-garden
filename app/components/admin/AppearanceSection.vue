<script setup lang="ts">
import { Check, Sparkles } from 'lucide-vue-next'
import { APP_VERSION_LABEL } from '#shared/version'
import { SKIN_GROUP_LABEL, type SkinGroup } from '#shared/skins'

const { skin, skinMeta, setSkin } = useSkin()
const { isDark, toggleTheme } = useTheme()

const skinGroups = computed(() =>
  (['classic', 'themed'] as SkinGroup[])
    .map((key) => ({ key, label: SKIN_GROUP_LABEL[key], items: skinMeta.filter((m) => m.group === key) }))
    .filter((g) => g.items.length > 0)
)
</script>

<template>
  <section class="mb-6 rounded-card border border-line bg-surface p-5" data-admin-appearance>
    <h2 class="text-ds-lg font-semibold text-ink mb-4 flex items-center gap-2">
      <Sparkles class="w-4 h-4 text-accent-text" />外观
    </h2>

    <div class="space-y-4">
      <div>
        <p class="text-ds-xs text-ink-3 mb-2">界面主题（10 套 × 亮暗）</p>
        <div v-for="g in skinGroups" :key="g.key" class="mb-3 last:mb-0">
          <p class="text-ds-xs font-mono uppercase tracking-[0.14em] text-ink-3 mb-1.5">{{ g.label }}</p>
          <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <button
              v-for="m in g.items"
              :key="m.id"
              type="button"
              class="text-left px-3.5 py-3 rounded-card border transition-colors duration-micro"
              :class="skin === m.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2'"
              :aria-pressed="skin === m.id"
              :data-skin-option="m.id"
              @click="setSkin(m.id)"
            >
              <span class="flex items-center gap-2">
                <span class="text-ds-sm font-semibold" :class="skin === m.id ? 'text-accent-text' : 'text-ink'">{{ m.label }}</span>
                <Check v-if="skin === m.id" class="w-3.5 h-3.5 text-accent-text" />
              </span>
              <span class="block text-ds-xs text-ink-3 mt-1">{{ m.hint }}</span>
            </button>
          </div>
        </div>
      </div>

      <div>
        <p class="text-ds-xs text-ink-3 mb-2">界面模式</p>
        <div class="flex flex-wrap items-center gap-2">
          <AppStyleMenu />
          <ImmersiveToggle />
        </div>
        <p class="mt-2 text-ds-xs text-ink-3 leading-summary">
          经典双栏 / 极简阅读 / 三栏工作台随时可切换；沉浸模式为独立专注层，退出后回到原布局，路由与草稿保持不变。
        </p>
      </div>

      <div class="flex items-center justify-between gap-3 pt-3 border-t border-line">
        <div>
          <p class="text-ds-sm text-ink">版本</p>
          <p class="text-ds-xs text-ink-3 mt-0.5">当前部署的数字花园版本号</p>
        </div>
        <span class="h-9 inline-flex items-center px-3 rounded-pill border border-line text-ds-sm text-ink-2 font-mono" data-app-version>{{ APP_VERSION_LABEL }}</span>
      </div>

      <div class="flex items-center justify-between gap-3 pt-3 border-t border-line">
        <div>
          <p class="text-ds-sm text-ink">明暗</p>
          <p class="text-ds-xs text-ink-3 mt-0.5">当前：{{ isDark ? '暗色' : '亮色' }}（全套 10 种皮肤均含独立亮暗令牌）</p>
        </div>
        <button
          type="button"
          class="h-9 px-3 rounded-pill border border-line text-ds-sm text-ink-2 hover:bg-surface-2 transition-colors duration-micro"
          :aria-pressed="isDark"
          data-admin-theme-toggle
          @click="toggleTheme()"
        >切换到{{ isDark ? '亮色' : '暗色' }}</button>
      </div>
    </div>
  </section>
</template>
