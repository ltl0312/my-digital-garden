<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

/**
 * 知识运维面板 —— 把「体检 / 缺口 / 词表 / 陈旧 / 语义 / 运维」六块能力收在一处。
 *
 * 数据全部来自 admin 健康与标签端点，本组件只做展示与触发，不改任何笔记内容
 * （唯一的写操作是「标记已复核」与「别名表增删」，两者都不碰 vault 文件）；
 * 真正的批量改写入口在断链巡检区块里，那里有 dryRun → 确认 → 落盘的三段式。
 */

type TabKey = 'overview' | 'graph' | 'gaps' | 'lexicon' | 'stale' | 'semantic' | 'ops'

interface Trend {
  previousAt: string | null
  added: number
  fixed: number
  recurring: number
  snapshots: number
}
interface SummaryPayload {
  generatedAt: string
  broken: { total: number; scannedAt: string | null; trend: Trend | null }
  graph: { notes: number; orphans: number; deadEnds: number; hubs: number }
  suggestions: { pending: number }
  tags: { aliases: number }
  embeddings: { model: string; covered: number; notes: number; ratio: number }
  stale: { days: number; total: number }
}
interface GraphPayload {
  orphans: { slug: string; title: string; path: string }[]
  deadEnds: { slug: string; title: string; outgoing: number }[]
  hubs: { slug: string; title: string; incoming: number }[]
  counts: { notes: number; links: number; hubs: number }
}
interface GapPayload {
  items: { key: string; targets: string[]; referrers: number; samples: { slug: string; title: string }[] }[]
}
interface LexiconPayload {
  notes: { total: number; tagged: number; untagged: number; avgTagsPerNote: number }
  tags: { distinct: number; usages: number; namespaced: number; bare: number; namespaceRatio: number }
  namespaces: { name: string; tags: number; usages: number }[]
  longTail: { tags: number; ratio: number; samples: { name: string; usages: number }[] }
  top: { name: string; usages: number }[]
  mergeCandidates: { canonical: string; canonicalCount: number; variants: string[] }[]
  aliases: { alias: string; canonical: string }[]
}
interface StaleItem { slug: string; title: string; reviewedAt: string | null; updatedAt: string; days: number }
interface SemanticItem { slug: string; title: string; score: number; path: string }

// Nuxt 的 $fetch 类型会把路由字面量拿去和全部路由做递归匹配，在本文件会触发 TS2321
// （excessive stack depth，和 app/composables/useFacets.ts:173 同源的既有问题）。
// 后台面板只需要「URL + method + body」，这里显式降级为宽松签名，运行时行为不变。
const apiFetch = $fetch as unknown as <T>(
  url: string,
  opts?: { method?: string; body?: unknown; query?: Record<string, unknown> }
) => Promise<T>
const tab = ref<TabKey>('overview')
const busy = ref('')
const error = ref('')
const notice = ref('')

const summary = ref<SummaryPayload | null>(null)
const graph = ref<GraphPayload | null>(null)
const gaps = ref<GapPayload | null>(null)
const lexicon = ref<LexiconPayload | null>(null)
const stale = ref<{ days: number; items: StaleItem[] } | null>(null)
const staleDays = ref(180)
const semanticQuery = ref('')
const semanticHits = ref<SemanticItem[]>([])
const aliasDraft = ref({ alias: '', canonical: '' })
const autofixPlan = ref<{ target: string; to: string; rule: string; references: number }[] | null>(null)
// 维护动作：增量重算 / 目录索引
const refreshInfo = ref<{ stale: number; published: number; reasons: Record<string, number>; remaining?: number } | null>(null)
const mocDir = ref('')
const mocPreview = ref<{ targetSlug: string; notes: number; groups: number; exists: boolean; markdown: string } | null>(null)
const mocOverwrite = ref(false)
const mocLlm = ref(false)

const tabs: { key: TabKey; label: string }[] = [
  { key: 'overview', label: '总览' },
  { key: 'graph', label: '图谱体检' },
  { key: 'gaps', label: '知识缺口' },
  { key: 'lexicon', label: '词表司南' },
  { key: 'stale', label: '陈旧复核' },
  { key: 'semantic', label: '语义检索' },
  { key: 'ops', label: '维护动作' }
]

function warn(message: string) {
  error.value = message
  notice.value = ''
}

function done(message: string) {
  notice.value = message
  error.value = ''
}

async function call<T>(key: string, fn: () => Promise<T>): Promise<T | null> {
  busy.value = key
  try {
    return await fn()
  } catch (err: any) {
    warn(err?.data?.message || err?.message || '请求失败')
    return null
  } finally {
    busy.value = ''
  }
}

async function loadSummary() {
  const data = await call('summary', () => $fetch<SummaryPayload>('/api/admin/health/summary?staleDays=180'))
  if (data) summary.value = data
}

async function loadGraph() {
  const data = await call('graph', () => $fetch<GraphPayload>('/api/admin/health/graph?limit=40&hubMin=30'))
  if (data) graph.value = data
}

async function loadGaps() {
  const data = await call('gaps', () => $fetch<GapPayload>('/api/admin/health/gaps?limit=20'))
  if (data) gaps.value = data
}

async function loadLexicon() {
  const data = await call('lexicon', () => $fetch<LexiconPayload>('/api/admin/tags/lexicon'))
  if (data) lexicon.value = data
}

async function loadStale() {
  const data = await call('stale', () => $fetch<{ days: number; items: StaleItem[] }>(`/api/admin/health/stale?days=${staleDays.value}&limit=100`))
  if (data) stale.value = data
}

async function openTab(key: TabKey) {
  tab.value = key
  if (key === 'overview') await loadSummary()
  else if (key === 'graph' && !graph.value) await loadGraph()
  else if (key === 'gaps' && !gaps.value) await loadGaps()
  else if (key === 'lexicon' && !lexicon.value) await loadLexicon()
  else if (key === 'stale' && !stale.value) await loadStale()
}

async function scanBroken() {
  const data = await call('scan', () => $fetch<{ ok: boolean; total: number; scanned: number }>('/api/admin/health/broken', { method: 'POST' }))
  if (data) {
    done(`巡检完成：扫了 ${data.scanned} 篇，发现 ${data.total} 个断链目标`)
    await loadSummary()
  }
}

const { confirm } = useConfirm()
const noteHref = (slug: string) => `/notes/${String(slug || '').split('/').map(encodeURIComponent).join('/')}`

async function runAutofix(apply: boolean) {
  if (apply) {
    const ok = await confirm({
      title: '确认按规则批量改写断链？',
      message: `将按预演结果直接修改磁盘中的 Markdown 源文件（共 ${autofixPlan.value?.length || 0} 条规则），请确认已备份。`,
      confirmText: '执行改写',
      danger: true
    })
    if (!ok) return
  }
  const data = await call(apply ? 'autofix-apply' : 'autofix-plan', () =>
    $fetch<{ planned: number; fixable: number; manual: number; applied?: number; skipped?: number; suggestions?: { target: string; to: string; rule: string; references: number }[] }>(
      '/api/admin/health/broken/autofix',
      { method: 'POST', body: { dryRun: !apply } }
    )
  )
  if (!data) return
  if (!apply) {
    autofixPlan.value = data.suggestions ?? []
    done(`预演：${data.fixable} 个能自动修、${data.manual} 个要人工看（未写盘）`)
  } else {
    autofixPlan.value = null
    done(`已按规则改写：修复 ${data.applied ?? 0} 个目标，跳过 ${data.skipped ?? 0} 个`)
    await loadSummary()
  }
}

async function backfillEmbeddings(force: boolean) {
  const data = await call(force ? 'embed-force' : 'embed', () =>
    $fetch<{ written: number; skipped: number; remaining: number; scanned: number }>('/api/admin/embeddings/backfill', {
      method: 'POST',
      body: { limit: 400, force }
    })
  )
  if (data) {
    done(`向量索引：扫 ${data.scanned}、写 ${data.written}、跳过 ${data.skipped}、剩余 ${data.remaining}`)
    await loadSummary()
  }
}

async function markReviewed(items: StaleItem[], clear = false) {
  if (items.length > 1) {
    const ok = await confirm({
      title: clear ? '批量清除复核标记？' : '批量标记为已复核？',
      message: `将批量写入 ${items.length} 篇笔记的 frontmatter。`,
      confirmText: '确认执行',
    })
    if (!ok) return
  }
  const slugs = items.map(i => i.slug)
  const data = await call('reviewed', () =>
    $fetch<{ matched: number }>('/api/admin/health/reviewed', { method: 'POST', body: { slugs, clear } })
  )
  if (data) {
    done(clear ? `已清除 ${data.matched} 篇的复核标记` : `已把 ${data.matched} 篇标记为已复核`)
    await loadStale()
    await loadSummary()
  }
}

async function runSemanticSearch() {
  const q = semanticQuery.value.trim()
  if (!q) return
  const data = await call('semantic', () => $fetch<{ items: SemanticItem[] }>(`/api/search/semantic?q=${encodeURIComponent(q)}&limit=12`))
  if (data) semanticHits.value = data.items
}

async function addAlias() {
  const alias = aliasDraft.value.alias.trim()
  const canonical = aliasDraft.value.canonical.trim()
  if (!alias || !canonical) {
    warn('别名与正式名都要填')
    return
  }
  const data = await call('alias-add', () =>
    $fetch<{ ok: boolean }>('/api/admin/tags/aliases', { method: 'POST', body: { alias, canonical } })
  )
  if (data) {
    aliasDraft.value = { alias: '', canonical: '' }
    done(`已登记：${alias} → ${canonical}（此后审核会自动合并）`)
    await loadLexicon()
  }
}

async function dropAlias(alias: string) {
  const data = await call('alias-drop', () =>
    $fetch<{ ok: boolean }>('/api/admin/tags/aliases', { method: 'POST', body: { alias, remove: true } })
  )
  if (data) {
    done(`已移除别名 ${alias}`)
    await loadLexicon()
  }
}

const brokenDelta = computed(() => {
  const t = summary.value?.broken.trend
  if (!t) return null
  return t.added - t.fixed
})

function fmtDate(value: string | null | undefined) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function refreshSuggestions(dryRun: boolean) {
  const res = await call<{
    stale: number
    published: number
    reasons: Record<string, number>
    considered?: number
    remaining?: number
  }>('refresh', () =>
    apiFetch('/api/admin/suggestions/refresh' as string, {
      method: 'POST',
      body: { dryRun, limit: 300, useLlm: true }
    })
  )
  if (!res) return
  refreshInfo.value = res
  done(
    dryRun
      ? `全库 ${res.published} 篇里有 ${res.stale} 篇的建议已过时，尚未重算。`
      : `已按过时清单重算 ${res.considered ?? 0} 篇，还剩 ${res.remaining ?? 0} 篇。`
  )
}

async function previewMoc() {
  const dir = mocDir.value.trim()
  if (!dir) {
    warn('先填一个 vault 内的目录，例如 ltl/03-数据库')
    return
  }
  const res = await call<{
    targetSlug: string
    notes: number
    groups: number
    exists: boolean
    markdown: string
  }>('moc', () =>
    apiFetch('/api/admin/moc/generate' as string, { method: 'POST', body: { dir, useLlm: mocLlm.value } })
  )
  if (!res) return
  mocPreview.value = res
  done(`预览已生成：${res.notes} 篇 / ${res.groups} 节，目标 ${res.targetSlug}${res.exists ? '（已存在，覆盖需勾选）' : ''}`)
}

async function writeMoc() {
  const dir = mocDir.value.trim()
  if (!dir || !mocPreview.value) return
  const res = await call<{ targetSlug: string; overwritten: boolean }>('moc', () =>
    apiFetch('/api/admin/moc/generate' as string, {
      method: 'POST',
      body: { dir, write: true, overwrite: mocOverwrite.value, useLlm: mocLlm.value }
    })
  )
  if (!res) return
  mocPreview.value = null
  done(`已写入 ${res.targetSlug}${res.overwritten ? '（覆盖了旧索引）' : ''}`)
}

onMounted(loadSummary)
</script>

<template>
  <div class="ops-panel">
    <div class="ops-head">
      <div class="ops-tabs" role="tablist">
        <button
          v-for="t in tabs"
          :key="t.key"
          type="button"
          role="tab"
          :aria-selected="tab === t.key"
          :class="['ops-tab', tab === t.key && 'is-on']"
          @click="openTab(t.key)"
        >
          {{ t.label }}
        </button>
      </div>
      <div class="ops-actions">
        <button type="button" class="ops-btn" :disabled="busy === 'scan'" @click="scanBroken">
          {{ busy === 'scan' ? '巡检中…' : '刷新总览' }}
        </button>
        <button type="button" class="ops-btn" :disabled="busy === 'embed'" @click="backfillEmbeddings(false)">增量补向量</button>
      </div>
    </div>

    <p v-if="error" class="ops-msg is-bad">{{ error }}</p>
    <p v-else-if="notice" class="ops-msg is-ok">{{ notice }}</p>

    <!-- 总览 -->
    <section v-if="tab === 'overview'" class="ops-body">
      <div v-if="!summary" class="ops-empty">{{ busy === 'summary' ? '正在读取健康总览…' : '暂未获取到健康总览，请点上方重试。' }}</div>
      <template v-else>
        <div class="ops-cards">
          <div class="ops-card">
            <span class="ops-card-k">断链目标</span>
            <strong class="ops-card-v">{{ summary.broken.total }}</strong>
            <span class="ops-card-sub">
              上次巡检 {{ fmtDate(summary.broken.scannedAt) }}
              <template v-if="brokenDelta !== null"> · 较上次 {{ brokenDelta > 0 ? '+' : '' }}{{ brokenDelta }}</template>
            </span>
          </div>
          <div class="ops-card">
            <span class="ops-card-k">孤儿笔记</span>
            <strong class="ops-card-v">{{ summary.graph.orphans }}</strong>
            <span class="ops-card-sub">共 {{ summary.graph.notes }} 篇 · 死胡同 {{ summary.graph.deadEnds }} · 枢纽 {{ summary.graph.hubs }}</span>
          </div>
          <div class="ops-card">
            <span class="ops-card-k">待审建议</span>
            <strong class="ops-card-v">{{ summary.suggestions.pending }}</strong>
            <span class="ops-card-sub">标签别名 {{ summary.tags.aliases }} 条</span>
          </div>
          <div class="ops-card">
            <span class="ops-card-k">向量覆盖</span>
            <strong class="ops-card-v">{{ Math.round(summary.embeddings.ratio * 100) }}%</strong>
            <span class="ops-card-sub">{{ summary.embeddings.covered }}/{{ summary.embeddings.notes }} · {{ summary.embeddings.model }}</span>
          </div>
          <div class="ops-card">
            <span class="ops-card-k">超 {{ summary.stale.days }} 天未复核</span>
            <strong class="ops-card-v">{{ summary.stale.total }}</strong>
            <span class="ops-card-sub">按 reviewedAt 判，没有则退回 updatedAt</span>
          </div>
        </div>

        <div class="ops-trend">
          <h3>断链趋势</h3>
          <p v-if="!summary.broken.trend" class="ops-dim">还没有历史快照 —— 在上方「断链巡检与修复」模块再跑一次扫描即可生成趋势。</p>
          <p v-else class="ops-dim">
            对比 {{ fmtDate(summary.broken.trend.previousAt) }}：新增 {{ summary.broken.trend.added }} · 修好 {{ summary.broken.trend.fixed }} ·
            复发 {{ summary.broken.trend.recurring }} · 历史快照 {{ summary.broken.trend.snapshots }} 份
          </p>
        </div>
      </template>
    </section>

    <!-- 图谱体检 -->
    <section v-else-if="tab === 'graph'" class="ops-body">
      <div v-if="!graph" class="ops-empty">{{ busy === 'graph' ? '正在计算入链/出链…' : '未能获取图谱体检数据。' }}</div>
      <template v-else>
        <p class="ops-dim">
          共 {{ graph.counts.notes }} 篇、{{ graph.counts.links }} 条链接。孤儿 = 谁都没指向它；死胡同 = 它不指向任何内部笔记；
          枢纽 = 被 {{ 30 }} 篇以上引用，改它之前先想想。
        </p>
        <div class="ops-three">
          <div>
            <h3>孤儿（{{ graph.orphans.length }}）</h3>
            <ul class="ops-list">
              <li v-for="n in graph.orphans" :key="n.slug">
                <NuxtLink :to="noteHref(n.slug)">{{ n.title }}</NuxtLink>
                <span class="ops-dim">{{ n.path }}</span>
              </li>
            </ul>
          </div>
          <div>
            <h3>死胡同（{{ graph.deadEnds.length }}）</h3>
            <ul class="ops-list">
              <li v-for="n in graph.deadEnds" :key="n.slug">
                <NuxtLink :to="noteHref(n.slug)">{{ n.title }}</NuxtLink>
                <span class="ops-dim">出链 {{ n.outgoing }}</span>
              </li>
            </ul>
          </div>
          <div>
            <h3>枢纽（{{ graph.hubs.length }}）</h3>
            <ul class="ops-list">
              <li v-for="n in graph.hubs" :key="n.slug">
                <NuxtLink :to="noteHref(n.slug)">{{ n.title }}</NuxtLink>
                <span class="ops-dim">被引 {{ n.incoming }}</span>
              </li>
            </ul>
          </div>
        </div>
      </template>
    </section>

    <!-- 知识缺口 -->
    <section v-else-if="tab === 'gaps'" class="ops-body">
      <div v-if="!gaps" class="ops-empty">{{ busy === 'gaps' ? '正在归并断链簇…' : '未能获取知识缺口数据。' }}</div>
      <p v-else-if="!gaps.items.length" class="ops-dim">没有缺口 —— 所有被引用的标题都有笔记接住了。</p>
      <ul v-else class="ops-list">
        <li v-for="g in gaps.items" :key="g.key">
          <strong>{{ g.targets.join(' / ') }}</strong>
          <span class="ops-dim">被 {{ g.referrers }} 篇引用</span>
          <div class="ops-dim">
            引用来源：<template v-for="(s, i) in g.samples" :key="s.slug"><span v-if="i">、</span>{{ s.title }}</template>
          </div>
        </li>
      </ul>
    </section>

    <!-- 词表司南 -->
    <section v-else-if="tab === 'lexicon'" class="ops-body">
      <div v-if="!lexicon" class="ops-empty">{{ busy === 'lexicon' ? '正在统计标签分布…' : '未能获取词表统计数据。' }}</div>
      <template v-else>
        <div class="ops-cards">
          <div class="ops-card">
            <span class="ops-card-k">标签覆盖</span>
            <strong class="ops-card-v">{{ lexicon.notes.tagged }}/{{ lexicon.notes.total }}</strong>
            <span class="ops-card-sub">未打标签 {{ lexicon.notes.untagged }} · 篇均 {{ lexicon.notes.avgTagsPerNote }}</span>
          </div>
          <div class="ops-card">
            <span class="ops-card-k">命名空间合规率</span>
            <strong class="ops-card-v">{{ Math.round(lexicon.tags.namespaceRatio * 100) }}%</strong>
            <span class="ops-card-sub">{{ lexicon.tags.namespaced }} 带命名空间 / {{ lexicon.tags.bare }} 裸标签</span>
          </div>
          <div class="ops-card">
            <span class="ops-card-k">长尾</span>
            <strong class="ops-card-v">{{ lexicon.longTail.tags }}</strong>
            <span class="ops-card-sub">只出现一次 {{ Math.round(lexicon.longTail.ratio * 100) }}%</span>
          </div>
        </div>

        <div class="ops-two">
          <div>
            <h3>命名空间</h3>
            <ul class="ops-list">
              <li v-for="ns in lexicon.namespaces" :key="ns.name">
                <code>{{ ns.name }}</code>
                <span class="ops-dim">{{ ns.tags }} 个标签 · {{ ns.usages }} 次使用</span>
              </li>
            </ul>
          </div>
          <div>
            <h3>可合并候选</h3>
            <p v-if="!lexicon.mergeCandidates.length" class="ops-dim">没有明显重复。</p>
            <ul v-else class="ops-list">
              <li v-for="m in lexicon.mergeCandidates" :key="m.canonical">
                <strong>{{ m.canonical }}</strong>
                <span class="ops-dim">← {{ m.variants.join(' / ') }}</span>
                <button type="button" class="ops-mini" @click="aliasDraft = { alias: m.variants[0] || '', canonical: m.canonical }; addAlias()">
                  合并第一条
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div class="ops-alias">
          <h3>别名表（{{ lexicon.aliases.length }}）</h3>
          <p class="ops-dim">别名一旦登记，审核写库时会自动归并到正式名 —— 这是让同义标签收敛的唯一开关。</p>
          <div class="ops-alias-form">
            <input v-model="aliasDraft.alias" placeholder="别名，如 React.js" />
            <span class="ops-dim">→</span>
            <input v-model="aliasDraft.canonical" placeholder="正式名，如 前端/React" />
            <button type="button" class="ops-btn is-primary" :disabled="busy === 'alias-add'" @click="addAlias">登记</button>
          </div>
          <ul class="ops-list">
            <li v-for="a in lexicon.aliases" :key="a.alias">
              <code>{{ a.alias }}</code> → <code>{{ a.canonical }}</code>
              <button type="button" class="ops-mini" @click="dropAlias(a.alias)">移除</button>
            </li>
          </ul>
        </div>
      </template>
    </section>

    <!-- 陈旧复核 -->
    <section v-else-if="tab === 'stale'" class="ops-body">
      <div class="ops-inline">
        <label>
          超过
          <input v-model.number="staleDays" type="number" min="7" max="3650" class="ops-num" @change="loadStale" />
          天未复核
        </label>
        <button type="button" class="ops-btn" :disabled="busy === 'stale'" @click="loadStale">刷新</button>
        <button type="button" class="ops-btn" :disabled="!stale?.items.length" @click="markReviewed(stale?.items || [])">
          把这一批标记为已复核
        </button>
      </div>
      <div v-if="!stale" class="ops-empty">{{ busy === 'stale' ? '正在读取…' : '未能读取陈旧笔记列表。' }}</div>
      <p v-else-if="!stale.items.length" class="ops-dim">这一档没有陈旧笔记。</p>
      <ul v-else class="ops-list">
        <li v-for="n in stale.items" :key="n.slug">
          <NuxtLink :to="noteHref(n.slug)">{{ n.title }}</NuxtLink>
          <span class="ops-dim">{{ n.days }} 天 · 上次复核 {{ fmtDate(n.reviewedAt) }} · 改动 {{ fmtDate(n.updatedAt) }}</span>
          <button type="button" class="ops-mini" @click="markReviewed([n])">已复核</button>
        </li>
      </ul>
    </section>

    <!-- 语义检索 -->
    <section v-else-if="tab === 'semantic'" class="ops-body">
      <div class="ops-inline">
        <input v-model="semanticQuery" class="ops-search" placeholder="用一句话找笔记：Redis 缓存击穿怎么防？" @keydown.enter="runSemanticSearch" />
        <button type="button" class="ops-btn is-primary" :disabled="busy === 'semantic'" @click="runSemanticSearch">搜</button>
      </div>
      <p class="ops-dim">本地哈希向量（512 维，无需外部服务）。它比关键词宽容、比 LLM 便宜，适合「我大概记得写过」的那种找法。</p>
      <ul v-if="semanticHits.length" class="ops-list">
        <li v-for="h in semanticHits" :key="h.slug">
          <NuxtLink :to="noteHref(h.slug)">{{ h.title }}</NuxtLink>
          <span class="ops-dim">相似度 {{ h.score }} · {{ h.path }}</span>
        </li>
      </ul>
      <p v-else-if="semanticQuery" class="ops-dim">还没有结果 —— 回车或点「搜」。</p>
    </section>

    <!-- 维护动作：增量重算 + 目录索引 -->
    <section v-else class="ops-body">
      <div class="ops-inline">
        <button type="button" class="ops-btn" :disabled="busy === 'refresh'" @click="refreshSuggestions(true)">看有多少建议过时</button>
        <button type="button" class="ops-btn is-primary" :disabled="busy === 'refresh'" @click="refreshSuggestions(false)">重算过时的（≤300 篇）</button>
      </div>
      <p v-if="refreshInfo" class="ops-dim">
        全库 {{ refreshInfo.published }} 篇 · 过时 {{ refreshInfo.stale }} 篇（无建议 {{ refreshInfo.reasons.missing ?? 0 }} / 内容已改 {{ refreshInfo.reasons.stale ?? 0 }} / 标签或领域为空 {{ refreshInfo.reasons.bare ?? 0 }}）
      </p>
      <p class="ops-dim">只重算「确定过时」的那部分：没建议、内容改过、标签或领域为空。其余原样不动，省 token 也不打断正在审的行。</p>

      <hr style="margin: 18px 0; border: none; border-top: 1px solid var(--line, #2a2a30)" />

      <div class="ops-inline">
        <input v-model="mocDir" class="ops-search" placeholder="vault 目录，例如 ltl/03-数据库" />
        <button type="button" class="ops-btn" :disabled="busy === 'moc'" @click="previewMoc">预览索引</button>
      </div>
      <label class="ops-dim" style="display: inline-flex; gap: 6px; align-items: center; margin-right: 12px">
        <input v-model="mocLlm" type="checkbox" /> 用模型写导语（可选，不影响条目链接）
      </label>
      <template v-if="mocPreview">
        <p class="ops-dim">
          目标 <code>{{ mocPreview.targetSlug }}</code> · {{ mocPreview.notes }} 篇 / {{ mocPreview.groups }} 节
          <template v-if="mocPreview.exists"> · 已存在，覆盖需勾选</template>
        </p>
        <label v-if="mocPreview.exists" class="ops-dim" style="display: inline-flex; gap: 6px; align-items: center">
          <input v-model="mocOverwrite" type="checkbox" /> 允许覆盖
        </label>
        <pre style="max-height: 320px; overflow: auto; font-size: 12px; line-height: 1.6; padding: 12px; border-radius: 10px; background: color-mix(in oklab, currentColor 6%, transparent)">{{ mocPreview.markdown }}</pre>
        <button type="button" class="ops-btn is-primary" :disabled="busy === 'moc' || (mocPreview.exists && !mocOverwrite)" @click="writeMoc">写入索引页</button>
      </template>
      <p v-else class="ops-dim">索引按「目录 → 子目录」聚合，每条带阅读时长，链接用裸文件名，写完立即入库并刷新缓存。</p>
    </section>
  </div>
</template>

<style scoped>
.ops-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.ops-head {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
}
.ops-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2, transparent);
}
.ops-tab {
  padding: 5px 12px;
  border-radius: 8px;
  font-size: var(--ds-sm, 13px);
  color: var(--ink-3);
  transition: background 120ms, color 120ms;
}
.ops-tab:hover {
  color: var(--ink);
}
.ops-tab.is-on {
  background: var(--accent);
  color: var(--accent-ink);
}
.ops-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.ops-btn {
  padding: 5px 12px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  font-size: var(--ds-sm, 13px);
  color: var(--ink);
  transition: border-color 120ms, opacity 120ms;
}
.ops-btn:hover {
  border-color: var(--accent-60);
}
.ops-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ops-btn.is-primary {
  background: var(--accent);
  border-color: transparent;
  color: var(--accent-ink);
  font-weight: 600;
}
.ops-mini {
  margin-left: 8px;
  padding: 2px 8px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  font-size: 12px;
  color: var(--ink-3);
}
.ops-mini:hover {
  color: var(--ink);
  border-color: var(--accent-60);
}
.ops-msg {
  margin: 0;
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 12.5px;
}
.ops-msg.is-bad {
  color: var(--danger);
  border: 1px solid var(--danger-40);
}
.ops-msg.is-ok {
  color: var(--ink-2);
  border: 1px solid var(--line);
}
.ops-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.ops-empty {
  font-size: 13px;
  color: var(--ink-3);
}
.ops-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
}
.ops-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
}
.ops-card-k {
  font-size: 12px;
  color: var(--ink-3);
}
.ops-card-v {
  font-size: 22px;
  font-variant-numeric: tabular-nums;
  color: var(--ink);
}
.ops-card-sub {
  font-size: 11.5px;
  color: var(--ink-3);
}
.ops-dim {
  font-size: 12px;
  color: var(--ink-3);
}
.ops-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  font-size: 13px;
}
.ops-list li {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: baseline;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
}
.ops-list li:last-child {
  border-bottom: none;
}
.ops-two,
.ops-three {
  display: grid;
  gap: 16px;
}
.ops-two {
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
}
.ops-three {
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}
.ops-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-size: 13px;
  color: var(--ink-2);
}
.ops-num {
  width: 72px;
  margin: 0 4px;
  padding: 3px 6px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink);
  font-family: var(--font-mono, monospace);
  font-size: 12.5px;
}
.ops-search {
  flex: 1 1 320px;
  padding: 7px 10px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
  font-size: 13px;
}
.ops-search:focus {
  border-color: var(--accent-60);
  outline: none;
}
.ops-alias-form {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin: 8px 0;
}
.ops-alias-form input {
  padding: 6px 9px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
  font-size: 13px;
}
.ops-plan {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
}
.ops-plan ul {
  margin: 6px 0 10px;
  padding-left: 18px;
  font-size: 12.5px;
  color: var(--ink-2);
}
h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
code {
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  color: var(--ink-2);
}
</style>
