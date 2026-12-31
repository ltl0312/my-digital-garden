/**
 * 标签 / 领域自动分配的**规则引擎**（纯函数，零 IO，可单测/可对账）
 *
 * 设计立场与 server/utils/maturity.ts 一致：判定逻辑本身不碰数据库、不发请求，
 * 只吃一个「vault 上下文快照」，吐一个确定性的结论。这样同一份输入永远得到同一个建议，
 * 出问题能拿真实库跑对账脚本定位，而不是靠复现「当时的网络/模型状态」。
 *
 * 为什么规则先行：
 *   · 零成本、零外部依赖，`.env` 什么都不配也能用；
 *   · 结果可解释 —— 每条建议都带 reason，审核者能判断「为什么给我推这个标签」；
 *   · LLM 只作为**增强**（server/utils/llm.ts），可用时用它重排/补漏，不可用时本引擎兜底。
 *
 * 两条核心启发式（都在真实 Obsidian 库里成立）：
 *   ① 目录是弱标签、标签是强目录：同一目录下笔记共用得越多的标签，越可能是本篇该有的、
 *      但**尚未标上**的标签（本例只推「本篇没有的」，已标上的不重复推）。
 *   ② 领域 = 该笔记与其最相似笔记群所在的那个领域。用「标签重合度（余弦式）」度量相似度，
 *      与路径派生结果比对：一致就不提建议（keepCurrentDir=true），不一致才提示可换。
 *
 * 明确不做的事：**不发明新标签**。推荐只在 vault 既有标签（Tag 表 ∪ 全部 frontmatter tags）
 * 里选。理由是标签体系一旦被自动生成的新词污染，侧栏标签云与图谱的标签共有边都会退化；
 * 需要新标签时由审核者在界面上手输（那条路走 PATCH 元数据接口，不经过本引擎）。
 */
import { DOMAIN_FALLBACK, domainOfSlug } from '#shared/domain'

// ── 阈值（集中在这里，便于按真实库调参并对账） ──────────────────────────────
//
// 评分口径（matchStrength + suggestForNote）必须让「正文里出现该标签的完整词」
// **单独就足以达阈** —— 这是最直白也最可靠的信号。早前把正文命中只给 1 分、
// 而 tagMinScore=2，导致 `前端/TypeScript` 这种正文原文出现 `TypeScript` 的候选
// 得分 1.44 被丢弃（实测踩到）。现在命中强度本身就 ≥ 阈值。
export const SUGGEST_TH = {
  /** 应推标签的最低得分（= 一次末段词命中即可达阈） */
  tagMinScore: 2,
  /** 单篇最多推几个标签 */
  tagMax: 5,
  /** 候选标签名字符串**原样**出现在标题 → 最强信号（作者直接在标题里点了名） */
  titleWhole: 5,
  /** 候选标签的**末段词**出现在标题 */
  titleLast: 4,
  /** 候选标签名的某一段**原样**出现在正文（如 `前端/Vue` 的 `vue`） */
  bodyWhole: 2,
  /** 候选标签的**末段词**作为完整词出现在正文或标题 */
  bodyLast: 3,
  /** 同目录兄弟笔记每多一篇命中 +1 分（log2 收敛，避免「全库通用标签」靠数量霸榜） */
  siblingWeight: 1,
  /** 一篇笔记最多看多少个兄弟目录样本，避免超大目录把分数堆爆 */
  siblingSample: 120,
  /** 领域相似度：低于此值不提「换领域」建议（宁可不提，也不要噪音） */
  domainMinScore: 0.15,
  /** 领域相似度：候选必须比当前领域高出这么多才提建议 */
  domainMargin: 0.05,
  /** 归一化到 0-100 置信度时的上限参考分 */
  confidenceRef: 8,
  /**
   * 领域相似度的「路径先验」加分：当前领域来自目录派生时给当前领域加的分。
   * 目录是**人组织过的证据**（把笔记放进 `03-数据库/` 这件事本身就是判断），
   * 但它不是真理 —— 所以只加一点，且仍要跨过 domainMargin 才允许改写。
   */
  domainPathPrior: 0.05,
  /** 领域判定的最小证据量：query 至少要这么多个标签特征真的命中该领域，否则不算「相似」 */
  domainMinHits: 2,
  /** 领域判定：标题命中过的标签在 query 里放大这么多倍（标题是作者自己写的主题） */
  domainTitleBoost: 1.8,
  /** 领域判定：最多用多少个命中标签构造 query（长尾全塞进去会把向量稀释成噪声） */
  domainQueryMax: 24,
  /**
   * 领域判定：query 标签的最低命中强度（与 matchStrength 同口径）。
   * 取 bodyLast(3)：正文里出现完整词才算证据，只靠 bodyWhole(2) 的巧合子串不进 query。
   */
  domainQueryMinStrength: 3
} as const

export interface CandidateTag {
  /** vault 既有标签名（含 `ns/name` 形式） */
  name: string
  count: number
}

export interface VaultNoteLike {
  id: string
  slug: string
  title: string
  tags: string[]
  /** 显式领域（Note.domainLevel1），无则 null */
  domainLevel1?: string | null
  /**
   * 注意：这里**没有 content**。
   * 快照里的其它笔记只用来算「同目录共用标签」与「领域标签分布」，都只需要 tags，
   * 取全库正文会让每次判定拉几 MB 数据（曾因此让 explain 请求直接超时）。
   * 被判定的那一篇正文由调用方通过 SuggestInput.content 单独传入。
   */
}

export interface VaultContext {
  /** 全部候选标签（来自 Tag 表 + frontmatter tags 并集），带库内出现次数 */
  candidates: CandidateTag[]
  /** 全库笔记（用于同目录兄弟与领域相似度） */
  notes: VaultNoteLike[]
  /** 已知领域目录名（NN_Knowledge 下一层，来自 vault 树 / 全库 slug），用于领域白名单 */
  knownDomains: string[]
}

export interface SuggestInput {
  slug: string
  title: string
  /** 正文（Markdown，可含 frontmatter —— 内部会剥离） */
  content: string
  /** 本篇 frontmatter 里已声明的标签 */
  currentTags: string[]
  /** 本篇显式领域（Note.domainLevel1） */
  explicitDomain?: string | null
}

export interface TagSuggestion {
  name: string
  score: number
  reason: string
}

export interface DomainSuggestion {
  /** true = 建议保持当前目录（与路径派生一致，或没有更优候选） */
  keepCurrentDir: boolean
  /** 建议的领域名；keepCurrentDir=true 时为 null */
  domain: string | null
  /** 当前生效领域（显式优先，其次路径派生，最后兜底） */
  currentDomain: string
  /** 当前领域来自显式指定还是路径派生 */
  currentFrom: 'manual' | 'path' | 'fallback'
  /** 各候选领域的相似度得分（已排序，仅用于展示/排查） */
  scores: { domain: string; score: number; hits: number; evidence: string[] }[]
  reason: string
}

export interface SuggestResult {
  tags: TagSuggestion[]
  domain: DomainSuggestion
  /** 0-100：标签与领域两侧取加权平均，供界面排序与「低置信度需细看」提示 */
  confidence: number
  /** 判定依据（人话，直接展示在审核卡片上） */
  rationale: string[]
}

// ── 命名空间约束 ──────────────────────────────────────────────────────────

/**
 * 标签名是否带命名空间（形如 `前端/Vue`）。
 *
 * 为什么要有这条硬规则（用户 m04288 原话）：「需要杜绝生成没有命名空间的标签」。
 * 库里有 13 个历史遗留的无前缀标签（`Java` 49 次、`后端` 47 次、`前端` 40 次…），
 * 它们和 `Java/基础`、`前端/Vue` 是**两套并存**的体系：侧栏把它们全塞进「未分组」，
 * 图谱的标签共有边也因此分裂。只要引擎继续把裸标签当候选推荐，这套分裂就会一直扩散。
 */
export function hasNamespace(tag: string): boolean {
  const t = tag.trim()
  const i = t.indexOf('/')
  return i > 0 && i < t.length - 1
}

/** 标签的命名空间段（`前端/Vue3` → `前端`）；裸标签返回空串 */
export function namespaceOf(tag: string): string {
  const t = tag.trim()
  const i = t.indexOf('/')
  return i > 0 ? t.slice(0, i) : ''
}

/**
 * 给一个裸标签推断命名空间：统计「库里同样带这个裸标签的笔记，还用了哪些命名空间」，
 * 取支撑篇数最多的那个（并列时取标签名更短的，避免选到过窄的命名空间）。
 *
 * 数据驱动而非拍脑袋：`Java` 的持有者里若多数还用了 `后端/*`，那 `后端/Java` 就是有据可依的
 * 补全。返回三种情况，调用方必须区别对待：
 *   · `{ namespace, support }` —— 有据可依，可补全成 `namespace/裸标签`
 *   · `{ namespace: bare, selfNamespace: true }` —— 这个词**本身就是命名空间前缀**
 *     （`Java`、`前端`、`运维`… 库里同时存在 `Java/基础`、`前端/Vue`、`运维/Git`）。
 *     此时补全成 `Java/Java` 毫无意义，正确做法是**跳过**并说明原因。
 *   · `null` —— 库里没有任何共存证据，不猜。
 */
export function inferNamespace(
  bare: string,
  ctx: VaultContext
): { namespace: string; support: number; selfNamespace: boolean } | null {
  const target = bare.trim().toLowerCase()
  if (!target || hasNamespace(bare)) return null
  const tally = new Map<string, number>()
  for (const n of ctx.notes) {
    const hit = n.tags.some(t => t.trim().toLowerCase() === target)
    if (!hit) continue
    // 按**笔记**归一：一篇笔记里 `前端/Vue`、`前端/CSS`、`前端/Vite` 三个标签只算
    // 「这篇用过前端命名空间」一次。早前是按标签出现次数累加，等于让「同一篇里标签堆得多」的
    // 命名空间凭空占优 —— 那衡量的是写法密度，不是共存证据。
    const namespacesHere = new Set<string>()
    for (const t of n.tags) {
      const ns = namespaceOf(t)
      if (ns) namespacesHere.add(ns.trim())
    }
    for (const ns of namespacesHere) tally.set(ns, (tally.get(ns) ?? 0) + 1)
  }
  if (!tally.size) return null
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))
  const [namespace, support] = ranked[0]!
  return { namespace, support, selfNamespace: namespace.trim().toLowerCase() === target }
}

// ── 文本 → 词集合 ──────────────────────────────────────────────────────────

/** 剥离 YAML frontmatter（只用于分词，不改写原文） */
function bodyOf(markdown: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(markdown)
  return m ? markdown.slice(m[0].length) : markdown
}

/** 取出一段文本里的「词」：ASCII 单词（含 . / - 连接的版本号与技术名）+ CJK 连续片段与二元组 */
export function termsOf(text: string): string[] {
  if (!text) return []
  const out: string[] = []
  const ascii = text.match(/[A-Za-z][A-Za-z0-9]*(?:[._+-][A-Za-z0-9]+)*/g) || []
  for (const w of ascii) out.push(w.toLowerCase())
  // CJK：连续汉字片段，既取整段也取相邻二元组（中文没有空格，二元组是性价比最高的近似词）
  for (const run of text.match(/[\u4e00-\u9fff]{2,}/g) || []) {
    out.push(run)
    for (let i = 0; i + 2 <= run.length; i++) out.push(run.slice(i, i + 2))
  }
  return out
}

/** 标签名的可匹配形态：`前端/Vue3` → ['前端/vue3','vue3','前端']（小写，去空白） */
function tagTerms(tag: string): string[] {
  const t = tag.trim().toLowerCase()
  if (!t) return []
  const segs = t.split('/').filter(Boolean)
  const last = segs[segs.length - 1] ?? t
  return [...new Set([t, last, segs[0] ?? t].filter(Boolean))]
}

/**
 * 候选标签与「本篇文本」的相关度。返回 null = 不相关。
 *
 * 两条硬规则（都是踩过坑才定下来的）：
 *
 * ① **末段必须是完整词**，或整串/末段作为子串原样出现在原文里 —— 否则 `status/evergreen`
 *    会被 `split('/')` 拆出的短段误命中（`evergreen` 撞上正文里的英文单词）。
 *
 * ② **带命名空间且末段是中文时，命名空间也必须命中**。
 *    这是最关键的一条：命名空间承载了真正的语义，丢掉它就退化成「通用词匹配」——
 *    `Java/安全` 会因为正文里出现「安全」二字而命中，`Java/基础` 会因为「基础」而命中。
 *    生产实测：200 条建议被用户**全部驳回**，其中 `Java/基础` 出现 63 次、
 *    `type/MOC` 52 次，连「四种测试方式」被推 `Java/基础`、「React Router 指南」被推 `Java/安全`。
 *    而末段是 ASCII 技术词时（`前端/TypeScript` 的 `typescript`、`前端/CSS` 的 `css`）
 *    本身就足够有区分度，允许单独命中 —— 否则一篇讲 TypeScript 但不在前端目录下的笔记
 *    就永远拿不到 `前端/TypeScript`（这属于过度收紧，会误杀正确结果）。
 */
function matchStrength(
  tag: string,
  titleTerms: Set<string>,
  bodyTerms: Set<string>,
  /** 标题原文（小写）：整串标签名原样出现 = 作者亲手点了名，与分词结果互补 */
  titleLower: string,
  /** 正文原文（小写，已剥链接）：同上 */
  bodyLower: string,
  slugLower: string
): number | null {
  const segs = tag.trim().toLowerCase().split('/').filter(Boolean)
  const leaf = segs.length ? segs[segs.length - 1]! : ''
  const whole = tag.trim().toLowerCase()
  if (!whole) return null

  // ② 中文末段必须带命名空间证据（命名空间可来自标题/正文/路径 —— 笔记放在 `前端/` 目录下
  //    本身就是「这是前端笔记」的证据）
  if (segs.length >= 2 && !/^[\x20-\x7e]+$/.test(leaf)) {
    const ns = segs[0]!
    const nsHit = ns.length >= 2
      && (titleTerms.has(ns) || bodyTerms.has(ns) || slugLower.includes(ns))
    if (!nsHit) return null
  }

  // ① 末段必须是完整词（或 ASCII 词的前缀边界命中）
  //
  // 前缀只对 ASCII 末段开放：`node` 由标题里的 `nodejs` 命中是合理的（同一术语的写法差异），
  // 而 CJK 末段一律要求**完全相等** —— 中文子串命中太廉价了，「安全」会命中「网络安全」、
  // 「基础」会命中「基础语法/基础架构/基础概念」，那是把词频当语义。
  // 早前是全量 `t.includes(leaf)`，实测把 `Java/基础` 喷给了所有含「基础」二字的笔记。
  const asciiLeaf = /^[\x20-\x7e]+$/.test(leaf)
  const lastInTitle = leaf.length >= 2
    && (titleTerms.has(leaf) || (asciiLeaf && [...titleTerms].some(t => t !== leaf && t.startsWith(leaf))))
  const lastInBody = leaf.length >= 2 && bodyTerms.has(leaf)
  // 整串（`前端/Vue3`）原样出现在原文 —— 带着斜杠还能出现，基本就是作者把标签写进了标题/正文
  const wholeInTitle = whole.length >= 3 && titleLower.includes(whole)
  const wholeInBody = whole.length >= 3 && bodyLower.includes(whole)

  if (!(lastInTitle || lastInBody || wholeInTitle || wholeInBody)) return null

  let s = 0
  if (wholeInBody) s += SUGGEST_TH.bodyWhole
  if (wholeInTitle) s += SUGGEST_TH.titleWhole
  if (lastInTitle) s += SUGGEST_TH.titleLast
  else if (lastInBody) s += SUGGEST_TH.bodyLast
  return s > 0 ? s : null
}

// ── 主判定 ────────────────────────────────────────────────────────────────

/**
 * 判定一篇笔记该补哪些标签、领域是否该调整。
 * 纯函数：同样的 input + context 必然得到同样的 result。
 */
export function suggestForNote(input: SuggestInput, ctx: VaultContext): SuggestResult {
  const body = bodyOf(input.content || '')
  // 用于匹配的正文：剥掉 wiki 链接与 markdown 链接（含图片）的**目标**。
  // 理由：链接是「引用」而不是「内容」—— 正文里出现 `[[MOC - Vue3]]` 不代表这篇就是 MOC。
  // 早前不剥离，`type/MOC` 被推给 52 篇只是引用了 MOC 的笔记（用户实测全被驳回）。
  const matchText = body
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ')
  const titleTerms = new Set(termsOf(input.title || ''))
  const bodyTerms = new Set(termsOf(matchText))
  // 原文小写副本：分词会切碎整串标签名（`前端/Vue3` 在分词里从不出现），整串命中只能查原文
  const titleLower = (input.title || '').toLowerCase()
  const bodyLower = matchText.toLowerCase()
  // 路径也参与「命名空间」判定：笔记放在 `前端/` 目录下本身就是「这是前端笔记」的证据
  const slugLower = (input.slug || '').toLowerCase()

  const current = new Set(input.currentTags.map(t => t.trim()).filter(Boolean))
  const currentLower = new Set([...current].map(t => t.toLowerCase()))

  // ── ① 同目录兄弟笔记：目录是「弱标签」，兄弟共用的标签是强信号 ──────────────
  const dirPrefix = input.slug.includes('/') ? input.slug.slice(0, input.slug.lastIndexOf('/') + 1) : ''
  const siblings = ctx.notes.filter(n => n.id !== '' && n.slug !== input.slug && (dirPrefix ? n.slug.startsWith(dirPrefix) : true))
  const siblingTags = siblings.length ? siblings : []
  // 兄弟样本上限：超大目录（如收件箱）不能把分数堆爆。
  // 但**不能截断前 N 篇** —— 那依赖 DB 返回顺序（≈ 入库顺序），等于只统计最早入库的那批，
  // 大目录里共用标签的分布会被采样偏差拉偏（老笔记一套命名空间、新笔记另一套）。改等距抽样：
  // 对顺序不敏感，且把命中次数按「全量/样本」放大回去，避免大目录被系统性低估。
  const sibTotal = siblingTags.length
  const sampled = sibTotal > SUGGEST_TH.siblingSample
    ? Array.from(
        { length: SUGGEST_TH.siblingSample },
        (_, i) => siblingTags[Math.floor(i * sibTotal / SUGGEST_TH.siblingSample)]
      ).filter((n): n is VaultNoteLike => !!n)
    : siblingTags
  const sibScale = sampled.length ? sibTotal / sampled.length : 1

  const siblingHit = new Map<string, number>()
  const siblingSampleOf = new Map<string, string>()
  for (const s of sampled) {
    for (const t of s.tags) {
      const key = t.trim()
      if (!key) continue
      siblingHit.set(key, (siblingHit.get(key) ?? 0) + 1)
      if (!siblingSampleOf.has(key)) siblingSampleOf.set(key, s.title)
    }
  }

  // ── ② 逐候选打分 ────────────────────────────────────────────────────────
  //
  // 按**末段（leaf）**而不是整串去重：`Java` 与 `后端/Java` 是同一概念的两个命名空间层级，
  // 同时落到一篇笔记上就显示成「两个 Java 标签」。用户实测（m01824）：「第八阶段 - 文档 1：
  // Flyway 数据库迁移完全指南」同时有 `Java`(Tag id 26) 与 `后端/Java`(id 42) —— 查库确认
  // **没有任何字面重复**（没有只差大小写/空白的标签名、同笔记同名标签对数 = 0），纯粹是层级冗余。
  const leafOf = (t: string) => (t.split('/').filter(Boolean).pop() || t).trim().toLowerCase()
  /** 现有标签已覆盖的末段 */
  const currentLeaves = new Set([...current].map(leafOf))

  const scored: TagSuggestion[] = []
  /**
   * 被跳过的裸标签（无命名空间）：写进 rationale 让审核者知道「引擎看到了但没推」，
   * 以及为什么没推。不静默丢弃 —— 静默会让用户以为引擎漏判。
   */
  const bareSkipped: { bare: string; score: number; namespace: string | null; support: number; why: string }[] = []
  /** 库里已在使用的命名空间集合：用来区分「新建命名空间」与「归入已有命名空间」 */
  const existingNamespaces = new Set<string>()
  for (const c of ctx.candidates) {
    const ns = namespaceOf(c.name)
    if (ns) existingNamespaces.add(ns.trim().toLowerCase())
  }
  for (const c of ctx.candidates) {
    const name = c.name.trim()
    if (!name) continue
    // 已有标签不重复推（含大小写不同的等价写法）
    if (currentLower.has(name.toLowerCase())) continue
    // 末段已被现有标签覆盖 → 不再推它的另一种层级写法（已有 `后端/Java` 就不推 `Java`）
    if (currentLeaves.has(leafOf(name))) continue

    const strength = matchStrength(name, titleTerms, bodyTerms, titleLower, bodyLower, slugLower)

    // ⚠️ **必须有正文/标题证据才可能是候选**；同目录共用只能**加分**，绝不能单独入选。
    //
    // 早前的判据是「strength !== null || sib > 0」，而阈值 2 分配偶权重 1 时
    // `sib >= 3` 就能独立达标 —— 结果把每个目录里最常见的标签无差别喷到完全无关的笔记上：
    // 生产实测 200 条建议被用户**全部驳回**，其中 `Java/基础` 出现 63 次、`type/MOC` 52 次，
    // 连「四种测试方式」被推 `Java/基础`、「React Router 完全指南」被推 `Java/安全`。
    // 那种「目录里大家都有的标签」是目录级猜测，不是这篇笔记的内容，属于噪音而非建议。
    if (strength === null) continue

    const sib = Math.round((siblingHit.get(name) ?? 0) * sibScale)
    let score = strength
    const why: string[] = [strength >= SUGGEST_TH.titleLast ? '标题命中' : '正文命中']
    if (sib > 0) {
      // 兄弟命中按出现次数增长但收敛（log 增长避免「全库通用标签」靠数量霸榜）
      score += SUGGEST_TH.siblingWeight * Math.log2(1 + sib)
      why.push(`同目录 ${sib} 篇已用`)
    }
    if (c.count > 0) {
      // 库内越通用的标签越值得信任，但只给很小的加成，不能盖过内容命中
      score += Math.min(1, Math.log2(1 + c.count) / 10)
    }
    if (score < SUGGEST_TH.tagMinScore) continue

    // ── 命名空间硬约束（用户 m04288）────────────────────────────────────────
    //
    // 裸标签（`Java` / `后端` / `前端`…）一律不直接推荐：它们是历史遗留的第二套体系，
    // 侧栏归进「未分组」、图谱标签边分裂。分五级处理，每一级都给出可读依据：
    //
    //   ① 已带命名空间            → 原样推荐
    //   ② 裸标签 + 有共存证据      → 补全成 `后端/Java`（依据里写清几篇支撑）
    //   ③ 裸标签 + 它本身就是命名空间（`Java`、`前端`、`运维`：库里已有 `Java/基础`）
    //                             → **跳过**。补成 `Java/Java` 是废标签，而该归到哪个子类
    //                               属于内容判断，引擎不该替人拍板。
    //   ④ 裸标签 + 毫无共存证据    → 退回本篇领域名当命名空间（`运维/Docker`）；
    //                               该命名空间库里还没有时，依据里写明「新建命名空间（需审核同意）」
    //   ⑤ 连领域名都没有          → 跳过并记进 rationale
    //
    // 「需要我同意」的落点就是审核面板的逐条通过：建议本身不写任何笔记，
    // 只有人点了通过、看见 `新建命名空间「X」` 这句说明，新命名空间才会真的落库。
    let finalName = name
    if (!hasNamespace(name)) {
      const guess = inferNamespace(name, ctx)
      if (guess && !guess.selfNamespace) {
        finalName = `${guess.namespace}/${name}`
        why.push(`补全命名空间（同库 ${guess.support} 篇同时用「${guess.namespace}/」下的标签）`)
      } else if (guess?.selfNamespace) {
        bareSkipped.push({
          bare: name,
          score: Math.round(score * 100) / 100,
          namespace: guess.namespace,
          support: guess.support,
          why: `「${name}」本身已是命名空间前缀（库里已有「${guess.namespace}/」下的标签），裸标签属历史遗留；该归到哪个子类属于内容判断，未自动推荐`
        })
        continue
      } else {
        // 领域名当兜底命名空间。**但要排除兜底值本身**：`DOMAIN_FALLBACK`（「其他」）代表
        // 「判不出领域」，拿它当前缀会造出 `其他/Docker` 这种比裸标签更没信息量的废标签 ——
        // 那种情况下宁可跳过并说明，也不要往库里塞新垃圾。
        const rawNs = (input.explicitDomain || '').trim() || domainOfSlug(input.slug).domain || ''
        const fallbackNs = rawNs && rawNs !== DOMAIN_FALLBACK ? rawNs : ''
        if (!fallbackNs) {
          bareSkipped.push({
            bare: name,
            score: Math.round(score * 100) / 100,
            namespace: null,
            support: 0,
            why: `「${name}」无命名空间，且本篇判不出领域名（路径与内容都没给出可用前缀），已跳过`
          })
          continue
        }
        finalName = `${fallbackNs}/${name}`
        why.push(
          existingNamespaces.has(fallbackNs.trim().toLowerCase())
            ? `归入已有命名空间「${fallbackNs}/」（库里没有共存证据可推断更细的前缀，取本篇领域名）`
            : `新建命名空间「${fallbackNs}」（库里没有共存证据可推断，取本篇领域名；审核通过后才会创建）`
        )
      }
    }

    scored.push({ name: finalName, score: Math.round(score * 100) / 100, reason: why.join(' · ') })
  }
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  // 候选之间同一末段只保留得分最高者：`Java` 与 `后端/Java` 不该同时入选。
  // 排序已按分数降序，因此保留的是证据最强的那一个（更具体或更常用者）。
  const seenLeaves = new Set<string>()
  const deduped = scored.filter((s) => {
    const lf = leafOf(s.name)
    if (seenLeaves.has(lf)) return false
    seenLeaves.add(lf)
    return true
  })
  const tags = deduped.slice(0, SUGGEST_TH.tagMax)

  // ── ③ 领域：与「标签向量最相似的笔记群」所在领域比对 ──────────────────────
  const domain = suggestDomain(input, ctx, current, bodyTerms, titleTerms, titleLower, bodyLower, slugLower)

  // ── ④ 置信度：标签侧取最高分（相对参考分封顶），领域侧按相似度差值 ──────────
  const tagConf = tags.length ? Math.min(1, (tags[0]?.score ?? 0) / SUGGEST_TH.confidenceRef) : 0
  const domConf = domain.keepCurrentDir
    ? 0.5 // 保持现状是「安全的默认」，给中等置信度；不给 0 以免拉低整体可信度
    : Math.min(1, (domain.scores[0]?.score ?? 0) * 2)
  const confidence = Math.round((tags.length ? (tagConf * 0.7 + domConf * 0.3) : domConf) * 100)

  const rationale: string[] = []
  if (tags.length) {
    rationale.push(`标签来自 ${sampled.length} 篇同目录笔记的共用标签 + 正文/标题命中（候选池 ${ctx.candidates.length} 个既有标签），已排除本篇已有的 ${current.size} 个标签`)
  } else {
    rationale.push(current.size
      ? `已扫描 ${ctx.candidates.length} 个既有标签，未发现需要补充的（本篇现有 ${current.size} 个标签已覆盖同目录共用标签）；同目录样本 ${sampled.length} 篇`
      : `已扫描 ${ctx.candidates.length} 个既有标签，没有与标题/正文匹配上的候选；同目录样本 ${sampled.length} 篇`)
    if (ctx.candidates.length === 0) {
      rationale.push('提示：vault 标签库为空，先给几篇笔记打上标签，自动推荐才会有效果')
    }
  }
  rationale.push(domain.reason)
  // 领域判定的「可解释化」：把打分最高的几个领域连同支撑它的标签一起说出来。
  // 审核者看到的应该是证据而不是结论，否则「为什么给我推这个领域」永远只能靠猜。
  {
    const top = domain.scores.slice(0, 3)
    for (const s of top) {
      const evidence = s.evidence.slice(0, 4).join('、')
      rationale.push(
        `领域候选 ${s.domain}：相似度 ${s.score.toFixed(2)}，命中 ${s.hits} 个标签${evidence ? `（${evidence}${s.evidence.length > 4 ? '…' : ''}）` : ''}`
      )
    }
  }

  // ── ⑤ 被跳过的裸标签：不静默丢弃，写清原因 ────────────────────────────────
  //
  // 用户 m04288：「需要杜绝生成没有命名空间的标签」。跳过后必须让人知道引擎看见了它、
  // 为什么没推 —— 否则用户会以为是漏判，转头手工又加一个裸标签回去。
  const skippedBare = bareSkipped
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(b => `${b.why}（得分 ${b.score}）`)
  for (const s of skippedBare) rationale.push(s)

  // ── ⑥ 入选标签的命名空间说明 ──────────────────────────────────────────────
  //
  // `TagSuggestion.reason` 只活在内存里，落库时 tags 是纯名字数组（`string[]`）——
  // 所以「这条 `type/excalidraw` 是从裸标签补全来的」「这条会新建命名空间」这些话
  // 若不搬进 rationale，审核者在界面上就完全看不到依据，只能看到一个陌生的标签名。
  // 用户 m04288 要求「自行创建命名空间需要我同意」—— 同意的前提是看得见自己在批准什么。
  const nsNotes = tags
    .filter(t => t.reason.includes('命名空间'))
    .map(t => `「${t.name}」：${t.reason}`)
  for (const s of nsNotes.slice(0, 5)) rationale.push(s)

  return { tags, domain, confidence, rationale }
}

/**
 * 领域判定：把「这篇讲什么」与「各领域已沉淀的标签画像」做 IDF 加权余弦。
 *
 * 旧版为什么不准（这次重写解决的四个洞）：
 *   ① 把标签共现次数直接当向量分量。`type/笔记`、`type/MOC`、`状态/常青` 这类结构性标签几乎每篇都有，
 *      它们在每个领域都是满分特征，于是领域相似度实际只在比「谁家结构性标签更多」。
 *      现在每个标签乘 IDF，越普遍权重越低；`数据库/DuckDB` 这种独占标签才是真信号。
 *   ② 没有按领域规模归一。800 篇的前端与 40 篇的云端运维用同一把尺子，大领域天然占优。
 *      现在分量 = IDF × 该标签在本领域的篇数占比，规模差异被占比消掉。
 *   ③ query 里只要一个标签撞上某领域就可能过阈。单标签撞库是巧合，不是相似。
 *      现在要求至少 domainMinHits 个特征命中，且候选标签要够强（domainQueryMinStrength）才进 query。
 *   ④ 完全无视目录。一篇放在 `03-数据库/` 下的笔记，会被正文一句「Docker」推到「运维」。
 *      现在路径派生的当前领域带 domainPathPrior 先验——目录是人工组织过的证据，
 *      但仍要跨过 domainMargin 才允许改写：先验抬高门槛，不否决证据。
 *
 * 人工领域（domainSource=manual）永不覆盖，与 maturity 的「人工值优先」同一治理原则。
 */
function suggestDomain(
  input: SuggestInput,
  ctx: VaultContext,
  current: Set<string>,
  bodyTerms: Set<string>,
  titleTerms: Set<string>,
  /** 与候选打分同一份「已剥链接」的小写文本，口径不一致会让标签建议与领域判定互相打架 */
  titleLower: string,
  bodyLower: string,
  slugLower: string
): DomainSuggestion {
  const pathInfo = domainOfSlug(input.slug)
  const explicit = typeof input.explicitDomain === 'string' ? input.explicitDomain.trim() : ''
  const currentDomain = explicit || pathInfo.domain || DOMAIN_FALLBACK
  const currentFrom: 'manual' | 'path' | 'fallback' = explicit ? 'manual' : pathInfo.domain ? 'path' : 'fallback'

  // ── ① 全库一遍：df（多少篇用过该标签）+ 每个领域的标签画像 ──────────────────
  const total = ctx.notes.length || 1
  const df = new Map<string, number>()
  const domainNotes = new Map<string, number>()
  const domainBags = new Map<string, Map<string, number>>()
  for (const n of ctx.notes) {
    const tags = new Set<string>()
    for (const t of n.tags) {
      const k = String(t || '').trim().toLowerCase()
      if (k) tags.add(k)
    }
    for (const k of tags) df.set(k, (df.get(k) ?? 0) + 1)

    const declared = typeof n.domainLevel1 === 'string' ? n.domainLevel1.trim() : ''
    const d = declared || domainOfSlug(n.slug).domain || DOMAIN_FALLBACK
    domainNotes.set(d, (domainNotes.get(d) ?? 0) + 1)
    let bag = domainBags.get(d)
    if (!bag) {
      bag = new Map()
      domainBags.set(d, bag)
    }
    for (const k of tags) bag.set(k, (bag.get(k) ?? 0) + 1)
  }
  // df=0（库里没人用过的新标签）落到最高权重：它一出现就是独占信号
  const idfOf = (tag: string) => Math.log(1 + total / (1 + (df.get(tag) ?? 0)))
  const weightOf = (tag: string) => Math.max(0.05, idfOf(tag))

  // ── ② query：现有标签 + 标题/正文命中的候选（没打过标签的新笔记也能靠正文归域）──
  const query = new Map<string, number>()
  for (const t of current) {
    const k = String(t || '').trim().toLowerCase()
    if (k) query.set(k, weightOf(k))
  }
  const matched: { name: string; strength: number }[] = []
  for (const c of ctx.candidates) {
    const n = String(c.name || '').trim().toLowerCase()
    if (!n || query.has(n)) continue
    const st = matchStrength(c.name, titleTerms, bodyTerms, titleLower, bodyLower, slugLower)
    if (st === null || st < SUGGEST_TH.domainQueryMinStrength) continue
    matched.push({ name: n, strength: st })
  }
  // 强命中优先入选并封顶，避免长尾标签把 query 向量稀释成噪声
  matched.sort((a, b) => b.strength - a.strength || a.name.localeCompare(b.name))
  for (const m of matched.slice(0, SUGGEST_TH.domainQueryMax)) {
    const w = weightOf(m.name) * (m.strength >= SUGGEST_TH.titleLast ? SUGGEST_TH.domainTitleBoost : 1)
    query.set(m.name, Math.max(query.get(m.name) ?? 0, w))
  }

  let qNorm = 0
  for (const w of query.values()) qNorm += w * w
  qNorm = Math.sqrt(qNorm || 1)

  // ── ③ 逐领域求余弦：分量 = IDF × 该标签在本领域的占比 ─────────────────────
  const scores: { domain: string; score: number; hits: number; evidence: string[] }[] = []
  for (const [d, bag] of domainBags) {
    if (d === DOMAIN_FALLBACK) continue // 「其他」不是可指派的目标
    const inDomain = domainNotes.get(d) || 1
    let dot = 0
    let vNorm = 0
    const contrib: { tag: string; w: number }[] = []
    for (const [tag, c] of bag) {
      const w = weightOf(tag) * (c / inDomain)
      vNorm += w * w
      const q = query.get(tag)
      if (!q) continue
      dot += q * w
      contrib.push({ tag, w: q * w })
    }
    if (!dot) continue
    const score = dot / (qNorm * Math.sqrt(vNorm || 1))
    contrib.sort((a, b) => b.w - a.w || a.tag.localeCompare(b.tag))
    scores.push({
      domain: d,
      score: Math.round(score * 1000) / 1000,
      hits: contrib.length,
      evidence: contrib.slice(0, 3).map(c => c.tag)
    })
  }
  scores.sort((a, b) => b.score - a.score || a.domain.localeCompare(b.domain))

  const best = scores.find(s => s.domain !== currentDomain)
  const curHit = scores.find(s => s.domain === currentDomain)
  // 路径先验只加在目录派生的领域上；人工领域走下面的直通分支
  const curScore = (curHit?.score ?? 0) + (currentFrom === 'path' ? SUGGEST_TH.domainPathPrior : 0)
  const bestScore = best?.score ?? 0
  const evidenceOk = !!best && best.hits >= SUGGEST_TH.domainMinHits
  const ev = best && best.evidence.length ? `命中特征 ${best.evidence.map(e => `「${e}」`).join('、')}` : ''

  if (currentFrom === 'manual') {
    return {
      keepCurrentDir: true,
      domain: null,
      currentDomain,
      currentFrom,
      scores,
      reason: `领域「${currentDomain}」为人工指定，自动判定不覆盖`
    }
  }
  if (!best || !evidenceOk || bestScore < SUGGEST_TH.domainMinScore || bestScore - curScore < SUGGEST_TH.domainMargin) {
    return {
      keepCurrentDir: true,
      domain: null,
      currentDomain,
      currentFrom,
      scores,
      reason: !best
        ? '标签特征与任何已知领域都不相似，建议保持现状'
        : !evidenceOk
          ? `最接近的「${best.domain}」只有 ${best.hits} 个特征命中（低于 ${SUGGEST_TH.domainMinHits}），证据不足，保持现状`
          : currentFrom === 'path'
            ? `目录派生的领域「${currentDomain}」与标签特征一致（${Math.round(curScore * 1000) / 1000} ≥ ${best.domain} 的 ${bestScore}），无需调整`
            : `「${best.domain}」相似度 ${bestScore} 未明显超过当前领域（${Math.round(curScore * 1000) / 1000}），保持现状`
    }
  }
  return {
    keepCurrentDir: false,
    domain: best.domain,
    currentDomain,
    currentFrom,
    scores,
    reason: `标签特征更接近「${best.domain}」（相似度 ${bestScore}，当前「${currentDomain}」${Math.round(curScore * 1000) / 1000}；${ev}）`
  }
}

/** 从全库 note 行归一化出 VaultContext 需要的 notes 数组（供服务端编排层调用） */
export function toVaultNotes(rows: Array<{
  id: string
  slug: string
  title: string
  domainLevel1?: string | null
  tags: Array<{ tag: { name: string } | null }>
}>): VaultNoteLike[] {
  return rows.map(r => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    domainLevel1: r.domainLevel1 ?? null,
    tags: r.tags.map(t => t.tag?.name).filter((n): n is string => !!n)
  }))
}
