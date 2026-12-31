<script setup lang="ts">
import { AlertTriangle, Link2Off, ShieldCheck } from 'lucide-vue-next'

/**
 * 统一断链巡检与修复面板（合并原 admin.vue 与 KnowledgeOpsPanel.vue 两套重复实现）：
 * - 单条行内修复（改写 / 加别名 / 新建存根 / 取消链接）
 * - 全库批量规则自动修复（先 dryRun 预演，确认后再写盘）
 */
const requestFetch = useRequestFetch()
const toast = useToast()
const { confirm } = useConfirm()

interface BrokenSource { slug: string; title: string }
interface BrokenItem { target: string; count: number; sources: BrokenSource[] }
interface BrokenReport { scannedAt: string | null; items: BrokenItem[]; total: number }
interface AutofixSuggestion { target: string; to: string; rule: string; references: number }
type FixAction = 'rewrite' | 'unlink' | 'alias' | 'create'
interface FixCandidate { slug: string; title: string; score: number; matched: string }
interface FixResult {
  ok: boolean
  action: FixAction
  target: string
  dryRun: boolean
  resolvedSlug: string | null
  aliasAddedTo: string | null
  createdSlug: string | null
  changed: { slug: string; replacements: number }[]
  failed: { slug: string; message: string }[]
  remainingReferrers: number
  needsRescan: boolean
}

const ACTION_LABEL: Record<FixAction, string> = {
  rewrite: '改写链接',
  alias: '加别名',
  unlink: '取消链接',
  create: '新建笔记'
}

const broken = ref<BrokenReport | null>(null)
const brokenScanning = ref(false)
const brokenError = ref('')
const brokenTouched = ref(false)

const autofixPlan = ref<AutofixSuggestion[] | null>(null)
const autofixBusy = ref(false)

const fixOpen = ref('')
const fixBusy = ref('')
const fixLoading = ref('')
const fixCandidates = ref<Record<string, FixCandidate[]>>({})
const fixManual = ref<Record<string, string>>({})
const fixNotice = ref<Record<string, string>>({})

const rel = (iso: string | null) => {
  if (!iso) return '从未使用'
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hr = Math.round(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.round(hr / 24)
  return `${day} 天前`
}

const loadBroken = async () => {
  brokenError.value = ''
  try {
    broken.value = await requestFetch<BrokenReport>('/api/admin/health/broken')
  } catch (e: any) {
    brokenError.value = e?.data?.message || e?.message || '没能读取巡检结果'
  } finally {
    brokenTouched.value = true
  }
}

const scanBroken = async () => {
  if (brokenScanning.value) return
  brokenScanning.value = true
  brokenError.value = ''
  try {
    await $fetch('/api/admin/health/broken', { method: 'POST' })
    broken.value = await requestFetch<BrokenReport>('/api/admin/health/broken')
  } catch (e: any) {
    brokenError.value = e?.data?.message || e?.message || '扫描失败'
  } finally {
    brokenScanning.value = false
    brokenTouched.value = true
  }
}

const runBatchAutofix = async (apply: boolean) => {
  if (autofixBusy.value) return
  if (apply) {
    const ok = await confirm({
      title: '确认按规则批量改写断链？',
      message: `将按预演结果直接改写磁盘中的 Markdown 文件（共 ${autofixPlan.value?.length || 0} 条规则），请确认已备份。`,
      confirmText: '执行批量改写',
      danger: true
    })
    if (!ok) return
  }
  autofixBusy.value = true
  try {
    const data = await $fetch<{
      fixable: number
      manual: number
      applied?: number
      skipped?: number
      suggestions?: AutofixSuggestion[]
    }>('/api/admin/health/broken/autofix', { method: 'POST', body: { dryRun: !apply } })
    if (!apply) {
      autofixPlan.value = data.suggestions ?? []
      toast.success(`预演完成：${data.fixable} 个可自动修，${data.manual} 个需人工确认`)
    } else {
      autofixPlan.value = null
      toast.success(`已批量修复 ${data.applied ?? 0} 个目标（跳过 ${data.skipped ?? 0}）`)
      await loadBroken()
    }
  } catch (e: any) {
    toast.error(e?.data?.message || '批量修复失败')
  } finally {
    autofixBusy.value = false
  }
}

const toggleFix = async (target: string) => {
  const next = fixOpen.value === target ? '' : target
  fixOpen.value = next
  if (!next || fixCandidates.value[target]) return
  fixLoading.value = target
  try {
    const res = await requestFetch<{ candidates: FixCandidate[] }>(
      `/api/admin/health/broken/candidates?target=${encodeURIComponent(target)}`
    )
    fixCandidates.value = { ...fixCandidates.value, [target]: res.candidates || [] }
  } catch (e: any) {
    fixCandidates.value = { ...fixCandidates.value, [target]: [] }
    toast.warn(e?.data?.message || '候选加载失败，可手动填写目标')
  } finally {
    fixLoading.value = ''
  }
}

const dropBrokenItem = (target: string) => {
  if (!broken.value) return
  const items = broken.value.items.filter(i => i.target !== target)
  broken.value = { ...broken.value, items, total: items.length }
  const rest = { ...fixCandidates.value }
  delete rest[target]
  fixCandidates.value = rest
  fixOpen.value = ''
}

const runFix = async (target: string, action: FixAction, to?: string) => {
  if (fixBusy.value) return
  const payload: Record<string, unknown> = { target, action, ...(to ? { to } : {}) }
  let plan: FixResult
  try {
    plan = await $fetch<FixResult>('/api/admin/health/broken/fix', { method: 'POST', body: { ...payload, dryRun: true } })
  } catch (e: any) {
    toast.error(e?.data?.message || '修复预检失败')
    return
  }

  if (action === 'rewrite' || action === 'unlink') {
    if (!plan.changed.length) {
      toast.warn('来源笔记里已经找不到这个链接了，重新扫描一次即可')
      return
    }
    const ok = await confirm({
      title: `${ACTION_LABEL[action]}（${plan.changed.length} 篇）`,
      message: action === 'rewrite'
        ? `把这些笔记里的 [[${target}]] 改成 [[${to}]]（显示名保留），改动直接写进 vault。`
        : `把这些笔记里的 [[${target}]] 降级为纯文本。`,
      detail: plan.changed.map(c => `${c.slug}.md`).slice(0, 8).join('\n')
        + (plan.changed.length > 8 ? `\n…共 ${plan.changed.length} 篇` : ''),
      confirmText: ACTION_LABEL[action],
      danger: action === 'unlink'
    })
    if (!ok) return
  } else {
    const ok = await confirm({
      title: action === 'alias' ? `给 ${to} 加别名` : '新建存根笔记',
      message: action === 'alias'
        ? `把「${target}」写进该笔记的 frontmatter aliases。`
        : `按目标路径建一篇带 aliases: ${target} 的存根笔记。`,
      confirmText: ACTION_LABEL[action]
    })
    if (!ok) return
  }

  fixBusy.value = target
  try {
    const res = await $fetch<FixResult>('/api/admin/health/broken/fix', { method: 'POST', body: payload })
    const parts: string[] = []
    if (action === 'rewrite' || action === 'unlink') {
      const n = res.changed.reduce((s, c) => s + c.replacements, 0)
      parts.push(n ? `改写 ${n} 处链接，涉及 ${res.changed.length} 篇` : '没有需要改写的地方')
    }
    if (res.aliasAddedTo) parts.push(`已给 ${res.aliasAddedTo} 加别名「${target}」`)
    if (res.createdSlug) parts.push(`已新建 ${res.createdSlug}.md`)
    if (res.failed.length) parts.push(`${res.failed.length} 篇写入失败`)
    parts.push(res.resolvedSlug ? `已解析到 ${res.resolvedSlug}` : '目标仍未解析')
    fixNotice.value = { ...fixNotice.value, [target]: parts.join('；') }
    if (res.failed.length) toast.error(`${res.failed.length} 篇写入失败`)
    else toast.success(`${ACTION_LABEL[action]}完成`)
    if (res.needsRescan && res.resolvedSlug) dropBrokenItem(target)
  } catch (e: any) {
    toast.error(e?.data?.message || '修复失败')
  } finally {
    fixBusy.value = ''
  }
}

const runManualRewrite = (target: string) => {
  const to = (fixManual.value[target] || '').trim()
  if (!to) { toast.warn('请先填写目标笔记路径（不带 .md）'); return }
  void runFix(target, 'rewrite', to)
}

onMounted(() => { void loadBroken() })
</script>

<template>
  <section class="mb-6 rounded-card border border-line bg-surface p-5">
    <div class="flex flex-wrap items-start justify-between gap-3 mb-1">
      <h2 class="text-ds-lg font-semibold text-ink flex items-center gap-2">
        <Link2Off class="w-4 h-4 text-accent-text" />断链巡检与修复
      </h2>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="px-3 py-2 rounded-ctl text-ds-xs border border-line bg-surface-2 text-ink-2 hover:bg-surface-3 disabled:opacity-45"
          :disabled="autofixBusy"
          @click="runBatchAutofix(false)"
        >{{ autofixBusy ? '预演中…' : '批量修复预演' }}</button>
        <button
          type="button"
          class="px-4 py-2 rounded-ctl text-ds-sm font-semibold transition-colors duration-base"
          :class="brokenScanning ? 'bg-surface-3 text-ink-3 cursor-not-allowed' : 'bg-accent text-[var(--accent-ink)] hover:opacity-90'"
          :disabled="brokenScanning"
          @click="scanBroken"
        >{{ brokenScanning ? '扫描中…' : '开始扫描' }}</button>
      </div>
    </div>

    <p class="text-ds-xs text-ink-3 mb-4">
      <template v-if="broken?.scannedAt">上次扫描：{{ rel(broken.scannedAt) }}</template>
      <template v-else-if="!brokenTouched">正在读取上次扫描结果…</template>
      <template v-else>还没有扫描记录 —— 点右上角按钮检查一遍全库双链。</template>
    </p>

    <!-- 批量规则自动修复预演结果 -->
    <div v-if="autofixPlan?.length" class="mb-4 rounded-card border border-[color:var(--accent-40)] bg-accent-soft p-4 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <p class="text-ds-sm font-semibold text-ink">可自动修复的断链（{{ autofixPlan.length }}）</p>
        <div class="flex items-center gap-2">
          <button type="button" class="px-2.5 py-1 rounded-ctl text-ds-xs border border-line bg-surface text-ink-2" @click="autofixPlan = null">收起</button>
          <button
            type="button"
            class="px-3 py-1 rounded-ctl text-ds-xs font-semibold bg-accent text-[var(--accent-ink)] disabled:opacity-45"
            :disabled="autofixBusy"
            @click="runBatchAutofix(true)"
          >确认批量改写</button>
        </div>
      </div>
      <ul class="space-y-1 max-h-48 overflow-y-auto text-ds-xs">
        <li v-for="p in autofixPlan.slice(0, 30)" :key="p.target" class="font-mono text-ink-2">
          {{ p.target }} → {{ p.to }} <span class="text-ink-3">（{{ p.rule }} · {{ p.references }} 处）</span>
        </li>
      </ul>
    </div>

    <div v-if="brokenError" class="rounded-card border border-[color:var(--danger-40)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] p-4">
      <p class="text-ds-sm font-semibold text-ink flex items-center gap-2">
        <AlertTriangle class="w-4 h-4 text-danger" />巡检失败
      </p>
      <p class="text-ds-xs text-ink-2 mt-1 break-words">{{ brokenError }}</p>
      <button type="button" class="mt-3 px-3 py-1.5 rounded-ctl text-ds-xs border border-line bg-surface text-ink-2 hover:bg-surface-3" @click="loadBroken">重试</button>
    </div>

    <div v-else-if="brokenScanning" class="rounded-card border border-line bg-surface-2 p-4 text-ds-sm text-ink-3">
      正在遍历全库双链…
    </div>

    <div v-else-if="broken && broken.total > 0" class="rounded-card border border-line bg-surface-2 p-4 overflow-x-auto">
      <p class="text-ds-sm text-ink mb-2">
        共 <span class="font-semibold text-danger">{{ broken.total }}</span> 个目标指向不存在的笔记
      </p>
      <table class="w-full text-ds-sm border-collapse">
        <thead>
          <tr class="text-left text-ds-xs text-ink-3">
            <th class="py-1.5 pr-3 font-medium">目标</th>
            <th class="py-1.5 pr-3 font-medium w-14">引用</th>
            <th class="py-1.5 pr-3 font-medium">来源笔记</th>
            <th class="py-1.5 font-medium w-20">修复</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="it in broken.items" :key="it.target">
            <tr class="border-t border-line hover:bg-surface-3 align-top">
              <td class="py-2 pr-3 font-mono text-ds-xs text-ink break-all">{{ it.target }}</td>
              <td class="py-2 pr-3 text-ink-2">{{ it.count }}</td>
              <td class="py-2">
                <NuxtLink
                  v-for="s in it.sources"
                  :key="s.slug"
                  :to="`/notes/${s.slug.split('/').map(encodeURIComponent).join('/')}`"
                  class="inline-block mr-2 mb-0.5 text-ds-xs text-accent-text hover:underline"
                >{{ s.title || s.slug }}</NuxtLink>
              </td>
              <td class="py-2">
                <button
                  type="button"
                  class="px-2.5 py-1 rounded-ctl text-ds-xs border border-line bg-surface text-ink-2 hover:bg-surface-3 whitespace-nowrap"
                  @click="toggleFix(it.target)"
                >{{ fixOpen === it.target ? '收起' : '修复' }}</button>
              </td>
            </tr>

            <tr v-if="fixOpen === it.target" class="bg-surface">
              <td colspan="4" class="px-3 py-3 border-t border-line">
                <div v-if="fixLoading === it.target" class="text-ds-xs text-ink-3">正在按标题相似度找候选…</div>
                <template v-else>
                  <div v-for="c in (fixCandidates[it.target] || [])" :key="c.slug" class="flex items-center gap-2 mb-1">
                    <div class="min-w-0 flex-1">
                      <p class="text-ds-xs text-ink truncate">{{ c.title }}</p>
                      <p class="text-ds-xs text-ink-3 font-mono truncate">{{ c.slug }}</p>
                    </div>
                    <span class="text-ds-xs text-accent-text shrink-0">{{ Math.round(c.score * 100) }}%</span>
                    <button type="button" class="shrink-0 px-2 py-1 rounded-ctl text-ds-xs border border-line bg-surface-2 text-ink hover:bg-surface-3" :disabled="!!fixBusy" @click="runFix(it.target, 'rewrite', c.slug)">改写</button>
                    <button type="button" class="shrink-0 px-2 py-1 rounded-ctl text-ds-xs border border-line bg-surface-2 text-ink-2 hover:bg-surface-3" :disabled="!!fixBusy" @click="runFix(it.target, 'alias', c.slug)">加别名</button>
                  </div>
                  <p v-if="!(fixCandidates[it.target] || []).length" class="text-ds-xs text-ink-3 mb-2">
                    没有足够相似的笔记 —— 可以手动填路径，或新建存根笔记。
                  </p>
                </template>

                <div class="flex flex-wrap items-center gap-2 mt-2">
                  <input
                    :value="fixManual[it.target] || ''"
                    type="text"
                    spellcheck="false"
                    placeholder="手动指定目标路径（不带 .md）"
                    class="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-ctl border border-line bg-surface-2 text-ds-xs text-ink font-mono"
                    @input="fixManual[it.target] = ($event.target as HTMLInputElement).value"
                  >
                  <button type="button" class="px-2.5 py-1 rounded-ctl text-ds-xs border border-line bg-surface-2 text-ink hover:bg-surface-3" :disabled="!!fixBusy" @click="runManualRewrite(it.target)">改写到此</button>
                  <button type="button" class="px-2.5 py-1 rounded-ctl text-ds-xs border border-line bg-surface-2 text-ink hover:bg-surface-3" :disabled="!!fixBusy" @click="runFix(it.target, 'create')">新建存根</button>
                  <button type="button" class="px-2.5 py-1 rounded-ctl text-ds-xs border border-line bg-surface-2 text-ink-3 hover:bg-surface-3" :disabled="!!fixBusy" @click="runFix(it.target, 'unlink')">取消链接</button>
                </div>

                <p v-if="fixNotice[it.target]" class="text-ds-xs text-ink-2 mt-2">{{ fixNotice[it.target] }}</p>
              </td>
            </tr>
            <tr v-else-if="fixNotice[it.target]">
              <td colspan="4" class="px-3 pb-2 text-ds-xs text-ink-3">{{ fixNotice[it.target] }}</td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <div v-else-if="broken?.scannedAt" class="rounded-card border border-line bg-surface-2 p-4 text-ds-sm text-ink-2 flex items-center gap-2">
      <ShieldCheck class="w-4 h-4 text-accent-text" />没有断链 —— 所有双链都指向存在的笔记。
    </div>
  </section>
</template>
