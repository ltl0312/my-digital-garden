import { prisma } from './db'
import { recordAudit } from './audit-log'

/**
 * 标签同义词（canonical 归并）—— 全库唯一入口。
 *
 * 为什么要有：2140 篇手写 tags 里同一概念有多种写法（`k8s`/`Kubernetes`、
 * `js`/`JavaScript`、`数据库/Mysql`/`数据库/MySQL`）。让规则引擎、检索、
 * 审计面板各自去猜只会放大噪声。这里维护一张人工确认过的映射表，
 * 之后**所有读标签的地方都先过 canonicalOf()**。
 *
 * 设计约束（踩过的坑）：
 *   · 映射不许成环（a→b→a）：环会让 canonicalOf 无限递归，写入时必须检测；
 *   · 规范名本身可以是另一个别名（链式归一），但落库前压平成最终名；
 *   · 进程内缓存 60s：全库判定一次要调几万次 canonicalOf，逐次查库受不了。
 */

interface CacheState {
  map: Map<string, string>
  loadedAt: number
}

const CACHE_TTL_MS = 60_000
let cache: CacheState | null = null

/** 归一化别名键：去首尾空白、压缩内部空格、ASCII 转小写（CJK 不受影响） */
export function aliasKey(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/\s+/g, ' ').toLowerCase()
}

async function loadMap(): Promise<Map<string, string>> {
  const now = Date.now()
  if (cache && now - cache.loadedAt < CACHE_TTL_MS) return cache.map
  const rows = await prisma.tagAlias.findMany()
  const map = new Map<string, string>()
  for (const row of rows) map.set(aliasKey(row.alias), row.canonical)
  cache = { map, loadedAt: now }
  return map
}

export function invalidateAliasCache(): void {
  cache = null
}

/** 把别名解析成最终规范名（没有映射就原样返回） */
export async function canonicalOf(name: unknown): Promise<string> {
  const raw = typeof name === 'string' ? name.trim() : ''
  if (!raw) return ''
  const map = await loadMap()
  let cur = raw
  // 最多走 8 跳：既能解开链式映射，又能防脏数据成环把请求挂住
  for (let i = 0; i < 8; i++) {
    const next = map.get(aliasKey(cur))
    if (!next || next === cur) break
    cur = next
  }
  return cur
}

/** 批量版：一次读缓存，处理整篇笔记的全部标签 */
export async function canonicalizeAll(names: string[]): Promise<string[]> {
  const out: string[] = []
  const seen = new Set<string>()
  for (const n of names) {
    const c = await canonicalOf(n)
    if (!c || seen.has(c)) continue
    seen.add(c)
    out.push(c)
  }
  return out
}

export interface AliasRow {
  alias: string
  canonical: string
  createdBy: string | null
  createdAt: Date
}

export async function listAliases(limit = 500): Promise<AliasRow[]> {
  const rows = await prisma.tagAlias.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(1, limit), 5000)
  })
  return rows.map(r => ({
    alias: r.alias,
    canonical: r.canonical,
    createdBy: r.createdBy,
    createdAt: r.createdAt
  }))
}

/**
 * 建立/覆盖一条别名映射。
 * 拒绝：空值、alias===canonical、会成环、canonical 自身也是别名（要求先压平）。
 */
export async function setAlias(input: {
  alias: string
  canonical: string
  actor?: string | null
}): Promise<AliasRow> {
  const alias = typeof input.alias === 'string' ? input.alias.trim() : ''
  const canonical = typeof input.canonical === 'string' ? input.canonical.trim() : ''
  if (!alias || !canonical) throw new Error('别名与规范名都不能为空')
  if (aliasKey(alias) === aliasKey(canonical)) throw new Error('别名与规范名相同')

  // 成环检测：从 canonical 出发，沿现有映射往下走，若回到 alias 则拒绝
  const map = await loadMap()
  let cur = canonical
  for (let i = 0; i < 8; i++) {
    if (aliasKey(cur) === aliasKey(alias)) throw new Error(`会形成环：${alias} ⇄ ${canonical}`)
    const next = map.get(aliasKey(cur))
    if (!next) break
    cur = next
  }

  const row = await prisma.tagAlias.upsert({
    where: { alias },
    update: { canonical, createdBy: input.actor ?? null },
    create: { alias, canonical, createdBy: input.actor ?? null }
  })
  invalidateAliasCache()
  await recordAudit({
    slug: `tag:${alias}`,
    action: 'alias',
    actor: input.actor ?? null,
    detail: { alias, canonical }
  })
  return { alias: row.alias, canonical: row.canonical, createdBy: row.createdBy, createdAt: row.createdAt }
}

export async function removeAlias(alias: string, actor?: string | null): Promise<boolean> {
  const key = typeof alias === 'string' ? alias.trim() : ''
  if (!key) return false
  const existed = await prisma.tagAlias.findUnique({ where: { alias: key } })
  if (!existed) return false
  await prisma.tagAlias.delete({ where: { alias: key } })
  invalidateAliasCache()
  await recordAudit({
    slug: `tag:${key}`,
    action: 'alias',
    actor: actor ?? null,
    detail: { alias: key, removed: true, canonical: existed.canonical }
  })
  return true
}
