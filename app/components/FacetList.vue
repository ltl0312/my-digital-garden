<script setup lang="ts">
// FacetList（spec ch.6）：目录行 = 色块 + 名称 + 占比条 + 数量；点击即筛选。
// 数据来源：/api/overview 的 sections（slug 前两段分桶），点击跳 /notes?dir=<路径>
import type { DomainFacet } from '~/composables/useFacets'

const props = defineProps<{ facets: DomainFacet[]; activeDir?: string }>()

/**
 * 「其他」桶的 dir 是空串（useFacets 把不属于任何领域目录的笔记归到这一桶）。
 * 原来直接写 activeDir === f.dir，于是 activeDir 默认 '' 时这一行永久高亮 ——
 * 冷启动就显示「当前选中：其他」，而点下去其实是清空筛选。两处错误合成一个假象。
 */
const isActive = (f: DomainFacet) => Boolean(f.dir) && props.activeDir === f.dir
/** 空 dir 的桶没有可用的筛选参数，渲染成不可点的说明行，而不是一条「点了等于回全部」的链接 */
const clickable = (f: DomainFacet) => Boolean(f.dir)
</script>

<template>
  <ul class="space-y-0.5">
    <li v-for="f in facets" :key="f.name">
      <NuxtLink
        v-if="clickable(f)"
        :to="`/notes?dir=${encodeURIComponent(f.dir)}`"
        class="group flex items-center gap-2 px-2.5 py-1.5 rounded-ctl transition-colors duration-micro"
        :class="isActive(f)
          ? 'bg-[var(--accent-soft)] text-ink'
          : 'hover:bg-surface-3 text-ink-2 hover:text-ink'"
        :aria-current="isActive(f) ? 'page' : undefined"
        :title="`筛选：${f.dir}（${f.count} 篇）`"
      >
        <span class="w-2.5 h-2.5 rounded-xs shrink-0 hue-chip" :style="{ '--h': `var(${f.hueVar})` }"></span>
        <span class="flex-1 text-ds-sm truncate">{{ f.name }}</span>
        <span class="w-14 h-1 rounded-full bg-surface-3 overflow-hidden shrink-0">
          <span
            class="block h-full rounded-full hue-bar transition-[width] duration-base ease-dawn"
            :style="{ '--h': `var(${f.hueVar})`, width: Math.max(3, Math.round(f.share * 100)) + '%' }"
          ></span>
        </span>
        <span class="w-8 text-right text-xs font-mono text-ink-3 tabular-nums">{{ f.count }}</span>
      </NuxtLink>

      <!-- 其他：没有可筛的 key，只说明这部分笔记不在任何领域目录下 -->
      <div
        v-else
        class="flex items-center gap-2 px-2.5 py-1.5 rounded-ctl text-ink-3"
        title="这些笔记不在任何「NN_Knowledge」领域目录下，因此没有可用的筛选参数"
      >
        <span class="w-2.5 h-2.5 rounded-xs shrink-0 hue-chip" :style="{ '--h': `var(${f.hueVar})` }"></span>
        <span class="flex-1 text-ds-sm truncate">{{ f.name }}</span>
        <span class="w-14 h-1 rounded-full bg-surface-3 overflow-hidden shrink-0">
          <span
            class="block h-full rounded-full hue-bar"
            :style="{ '--h': `var(${f.hueVar})`, width: Math.max(3, Math.round(f.share * 100)) + '%' }"
          ></span>
        </span>
        <span class="w-8 text-right text-xs font-mono tabular-nums">{{ f.count }}</span>
      </div>
    </li>
    <li v-if="!facets.length" class="px-2.5 py-2 text-xs text-ink-3">未发现目录</li>
  </ul>
</template>
