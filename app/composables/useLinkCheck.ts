import { onBeforeUnmount, ref, watch, type Ref } from 'vue'

/**
 * 编辑期实时链路校验：正文一变，就把 [[双链]] 逐个拿去问服务端「这个目标能解析吗」。
 *
 * 为什么不做成「本地拿全库 slug 集合自己比」：链路解析有三层语义（精确 slug → 末段
 * basename → aliases 别名），本地只复制前两层，结果一定是假的安心或假的警报。
 * 复用 `/api/admin/health/broken/candidates` 的意义在于它跑的就是巡检那一套解析，
 * 顺手还能把「最像的几个目标」带回来，写作时就能直接把链接接对。
 *
 * 用法：
 *   const content = ref(frontmatter + body)
 *   const { issues, checking, recheck } = useLinkCheck(content)
 *   <p v-for="i in issues" :key="i.target">{{ i.target }} → 未解析</p>
 *
 * 注意：这个接口需要管理员身份，只适合后台编辑页，不要往公开阅读页挂。
 */

const WIKI_LINK_RE = /\[\[(.*?)(?:\|(.*?))?\]\]/g
const DEBOUNCE_MS = 600

export interface LinkIssue {
  target: string
  alreadyResolves: boolean
  candidates: { slug: string; title: string; score: number; matched: string }[]
}

function extractTargets(content: string): string[] {
  const out = new Set<string>()
  const re = new RegExp(WIKI_LINK_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    const raw = (m[1] || '').trim()
    if (!raw) continue
    // 去掉 .md 后缀与 #锚点，只留目标本体（与服务端 normalizeLinkTarget 同口径）
    const target = raw.replace(/\.md$/i, '').replace(/#.*$/, '').replace(/^\/+|\/+$/g, '').trim()
    if (target) out.add(target)
  }
  return [...out]
}

export function useLinkCheck(content: Ref<string>, options: { debounceMs?: number; limit?: number } = {}) {
  const issues = ref<LinkIssue[]>([])
  const checking = ref(false)
  const lastCheckedAt = ref<string | null>(null)
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS
  const limit = options.limit ?? 3

  let timer: ReturnType<typeof setTimeout> | null = null
  let seq = 0

  async function checkNow() {
    const targets = extractTargets(content.value || '')
    if (!targets.length) {
      issues.value = []
      return
    }
    const mine = ++seq
    checking.value = true
    try {
      const results = await Promise.all(
        targets.slice(0, 200).map(async (target) => {
          try {
            const res = await $fetch<{ alreadyResolves: boolean; candidates: LinkIssue['candidates'] }>(
              `/api/admin/health/broken/candidates?target=${encodeURIComponent(target)}&limit=${limit}`
            )
            return { target, alreadyResolves: res.alreadyResolves, candidates: res.candidates || [] }
          } catch {
            return null
          }
        })
      )
      // 只认最后一次编辑的结果：连续打字时前面的请求会晚到，不能让它覆盖新的结论
      if (mine !== seq) return
      issues.value = results.filter((r): r is LinkIssue => Boolean(r) && r!.alreadyResolves === false)
      lastCheckedAt.value = new Date().toISOString()
    } finally {
      if (mine === seq) checking.value = false
    }
  }

  function schedule() {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void checkNow(), debounceMs)
  }

  watch(content, schedule, { immediate: true })
  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer)
    seq += 1
  })

  return { issues, checking, lastCheckedAt, recheck: checkNow }
}
