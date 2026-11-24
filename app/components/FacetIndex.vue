<script setup lang="ts">
// 分类索引：把「分类」做成一个真正能进去的地方
//
// 为什么必须有它：`/browse` 原先只有「带 kind+value 才成立」这一种活法，从底栏、rail、
// 命令面板点进来全是死空态（「这个分类链接不完整」）。而首页那套分类卡只覆盖 dir/type/maturity，
// 领域轴（useFacets.domains）压根没有入口。这里四个轴 + 常用标签一次列全，
// 并且每个链接都从 facetHref 拼 —— 侧栏、首页、索引页不可能拼出三种不同的 URL。
import { typeHueOf } from '#shared/note-types'
// facetHref 是模块级导出（不是 useActiveFacet 的返回值）：链接构造必须只有一份实现
import { facetHref, useActiveFacet } from '~/composables/useActiveFacet'

const props = withDefaults(defineProps<{
  /** 紧凑版：工作台右栏、窄屏抽屉里用，去掉大标题、缩到单列 */
  compact?: boolean
}>(), { compact: false })

const { overview, sections, domains, tags, totalNotes } = useFacets()
const { isActive } = useActiveFacet()

interface Bucket { key: string; label: string; count: number }

const types = computed<Bucket[]>(() => ((overview.value as any)?.types || []) as Bucket[])
const maturity = computed<any[]>(() => ((overview.value as any)?.maturity || []) as any[])

const MATURITY_HUES: Record<string, string> = {
  SEEDLING: '--seedling',
  GROWING: '--growing',
  EVERGREEN: '--evergreen'
}

// 领域轴只列真正能筛的桶：单篇的桶点进去等于「一篇」，噪声大于信息
const domainBuckets = computed(() => domains.value.filter(d => d.count > 1).slice(0, props.compact ? 8 : 16))
const topTags = computed(() => [...((tags.value as any[]) || [])].sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, props.compact ? 12 : 24))
const loading = computed(() => !overview.value && !totalNotes.value)

const maturityHue = (key: string) => MATURITY_HUES[String(key).toUpperCase()] || '--hue-misc'
</script>

<template>
  <div class="facet-index" :class="{ 'is-compact': props.compact }">
    <header v-if="!props.compact" class="mb-6">
      <h1 class="text-[26px] font-extrabold tracking-tight text-ink">分类</h1>
      <p class="mt-1 text-ds-sm text-muted">四个轴互不相同：目录看位置，类型看用途，成熟度看打磨程度，领域看主题。挑一个进去。</p>
    </header>

    <div v-if="loading" class="space-y-3" aria-busy="true">
      <div v-for="i in 3" :key="i" class="h-9 rounded-md animate-pulse" style="background: var(--surface-2)" />
    </div>

    <template v-else>
      <section v-if="sections.length" class="facet-block">
        <h2 class="facet-block-title">按目录<span>{{ sections.length }}</span></h2>
        <ul class="facet-grid">
          <li v-for="s in sections" :key="s.dir">
            <NuxtLink
              :to="facetHref('dir', s.dir)"
              class="facet-row"
              :aria-current="isActive('dir', s.dir) ? 'page' : undefined"
              :style="{ '--facet-hue': `var(${s.hueVar})` }"
            >
              <span class="facet-dot" />
              <span class="facet-name">{{ s.name }}</span>
              <span class="facet-count">{{ s.count }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section v-if="types.length" class="facet-block">
        <h2 class="facet-block-title">按类型<span>{{ types.length }}</span></h2>
        <ul class="facet-grid">
          <li v-for="t in types" :key="t.key">
            <NuxtLink
              :to="facetHref('type', t.key)"
              class="facet-row"
              :aria-current="isActive('type', t.key) ? 'page' : undefined"
              :style="{ '--facet-hue': `var(${typeHueOf(t.key)})` }"
            >
              <span class="facet-dot" />
              <span class="facet-name">{{ t.label }}</span>
              <span class="facet-count">{{ t.count }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section v-if="maturity.length" class="facet-block">
        <h2 class="facet-block-title">按成熟度</h2>
        <ul class="facet-grid">
          <li v-for="m in maturity" :key="m.key">
            <NuxtLink
              :to="facetHref('maturity', m.key)"
              class="facet-row"
              :aria-current="isActive('maturity', m.key) ? 'page' : undefined"
              :style="{ '--facet-hue': `var(${maturityHue(m.key)})` }"
            >
              <span class="facet-dot" />
              <span class="facet-name">{{ m.label }}</span>
              <span class="facet-count">{{ m.count }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section v-if="domainBuckets.length" class="facet-block">
        <h2 class="facet-block-title">按领域<span>{{ domainBuckets.length }}</span></h2>
        <ul class="facet-grid">
          <li v-for="d in domainBuckets" :key="d.name">
            <NuxtLink
              :to="facetHref('domain', d.name)"
              class="facet-row"
              :aria-current="isActive('domain', d.name) ? 'page' : undefined"
              :style="{ '--facet-hue': `var(${d.hueVar})` }"
            >
              <span class="facet-dot" />
              <span class="facet-name">{{ d.name }}</span>
              <span class="facet-count">{{ d.count }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section v-if="topTags.length" class="facet-block">
        <h2 class="facet-block-title">常用标签<span>{{ topTags.length }}</span></h2>
        <ul class="facet-chips">
          <li v-for="t in topTags" :key="t.name || t.label">
            <NuxtLink
              :to="facetHref('tag', t.name || t.label)"
              class="facet-chip"
              :aria-current="isActive('tag', t.name || t.label) ? 'page' : undefined"
            >
              {{ t.name || t.label }}<span class="facet-chip-count">{{ t.count }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <p v-if="!sections.length && !types.length && !maturity.length" class="text-ds-sm text-muted">
        还没有可分类的内容：库里一篇已发布笔记都没有。
      </p>
    </template>
  </div>
</template>

<style scoped>
.facet-index{display:grid;gap:26px}
.facet-index.is-compact{gap:20px}
.facet-block{display:grid;gap:8px}
.facet-block-title{display:flex;align-items:baseline;gap:8px;font-size:var(--fs-12,12px);font-weight:700;letter-spacing:.04em;color:var(--ink-2);text-transform:none}
.facet-block-title span{font-weight:500;color:var(--ink-3);font-size:11px}
.facet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
.facet-index.is-compact .facet-grid{grid-template-columns:1fr}
@media(max-width:640px){.facet-grid{grid-template-columns:1fr}}
.facet-row{display:flex;align-items:center;gap:8px;min-height:34px;padding:0 8px;border-radius:6px;color:var(--ink-2);transition:background 160ms cubic-bezier(.22,1,.36,1),color 160ms cubic-bezier(.22,1,.36,1)}
.facet-row:hover{background:var(--surface-2);color:var(--ink)}
.facet-row[aria-current="page"]{background:var(--accent-soft);color:var(--accent-text)}
.facet-row:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.facet-dot{width:6px;height:6px;border-radius:999px;flex:none;background:var(--facet-hue,var(--line))}
.facet-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.facet-count{flex:none;font-size:11px;font-variant-numeric:tabular-nums;color:var(--ink-3)}
.facet-chips{display:flex;flex-wrap:wrap;gap:6px}
.facet-chip{display:inline-flex;align-items:center;gap:6px;min-height:26px;padding:2px 9px;border-radius:999px;border:1px solid var(--line);font-size:12px;color:var(--ink-2);transition:background 160ms,border-color 160ms}
.facet-chip:hover{border-color:var(--line-strong);background:var(--surface-2)}
.facet-chip[aria-current="page"]{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-text)}
.facet-chip:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.facet-chip-count{font-size:10px;color:var(--ink-3);font-variant-numeric:tabular-nums}
</style>
