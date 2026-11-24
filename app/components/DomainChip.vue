<script setup lang="ts">
// 领域徽章（spec 6 三件套）：7 领域 + 其他，色相来自 DAWN 色族令牌
//
// 从「纯展示的 span」升格成分类入口：领域是四个分类轴之一（/browse?kind=domain&value=），
// 但此前只有分类页里那张「按领域」列表能到，笔记行/反链卡片上的领域徽标点了没反应 ——
// 用户看得见「数据库」这个分类却点不进去，等于少了一个入口。
//
// 为什么不是 <NuxtLink>：徽标几乎总是嵌在「整块可点的笔记行」里（NoteRow 的根是 NuxtLink、
// 反链卡片也是），再套一层 <a> 就是非法嵌套。这里用 <button> + navigateTo，
// 与行内「更多」按钮（NoteRow 的 MoreHorizontal）同一套处理：@click.stop 挡住父级导航。
import { hueVarOf } from '~/composables/useFacets'
import { facetHref } from '~/composables/useActiveFacet'

const props = withDefaults(defineProps<{
  name: string
  /** 覆盖色相变量名（如 --hue-backend）；缺省按领域名映射 */
  hue?: string
  size?: 'sm' | 'md'
  /** 是否作为「进入该领域」的分类入口；纯展示场景（如标签云里的示例）可关掉 */
  link?: boolean
  /**
   * 目录回退：这个 vault 里绝大多数笔记不在 `NN_Knowledge/<领域>` 结构下
   * （ltl 1600 篇走 `03-数据库/…`），`domainOfSlug` 解析出的 domain 是空串，
   * 于是「领域徽标」在它们身上根本不渲染 —— 升格成入口也等于没有。
   * 传了 dir 就把徽标指向目录轴（`/browse?kind=dir&value=`），名字用目录叶子名。
   */
  dir?: string
}>(), { size: 'md', link: true, dir: '' })

const hueVar = (n: string, h?: string) => h || hueVarOf(n)
const axis = computed<'dir' | 'domain'>(() => (props.dir ? 'dir' : 'domain'))
const to = computed(() => facetHref(axis.value, props.dir || props.name))
const label = computed(() => (axis.value === 'dir' ? `目录` : `领域`))
const go = () => { if (props.link) void navigateTo(to.value) }
const onKeydown = (e: KeyboardEvent) => {
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  go()
}
</script>

<template>
  <component
    :is="link ? 'button' : 'span'"
    :type="link ? 'button' : undefined"
    :title="link ? `查看${label}「${name}」的全部笔记` : undefined"
    :aria-label="link ? `查看${label}「${name}」的全部笔记` : undefined"
    class="tap-y inline-flex items-center gap-1.5 rounded-full hue-soft shrink-0 border border-[color:var(--line-60)]"
    :class="[
      size === 'sm' ? 'h-[22px] px-2 text-ds-xs' : 'h-[24px] px-2.5 text-ds-xs',
      link ? 'cursor-pointer transition-colors duration-micro hover:border-[color:var(--accent-40)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]' : ''
    ]"
    :style="{ '--h': `var(${hueVar(name, hue)})` }"
    @pointerdown.stop
    @click.stop.prevent="go"
    @keydown="onKeydown"
  >
    <i class="w-1.5 h-1.5 rounded-full hue-chip" :style="{ '--h': `var(${hueVar(name, hue)})` }"></i>
    <span class="font-semibold">{{ name }}</span>
  </component>
</template>
