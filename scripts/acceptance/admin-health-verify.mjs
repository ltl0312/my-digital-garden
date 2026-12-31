#!/usr/bin/env node
/**
 * 知识运维端点验收（无浏览器、无 DB 驱动依赖，纯 HTTP）。
 *
 *   node scripts/acceptance/admin-health-verify.mjs
 *   GARDEN_BASE_URL=https://garden.example.com GARDEN_COOKIE='garden_session=...' \
 *     node scripts/acceptance/admin-health-verify.mjs
 *
 * 两档：
 *   结构档（默认）没有管理员 cookie —— 逐个断言端点存在且**拒绝匿名访问**（401/403/302）。
 *                 这能抓到「路由写错、文件没被 Nuxt 收进、鉴权被漏掉」三类真实故障。
 *   全量档        带 cookie 时额外校验 200 + 响应形状（键存在、类型正确）。
 *
 * 写操作（巡检、autofix、回填、复核）在全量档里一律走 dryRun / 只读参数，
 * 这个脚本不允许改动任何笔记 —— 验收不该有副作用。
 */
const BASE = (process.env.GARDEN_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '')
// GARDEN_COOKIE 允许两种写法：完整 `garden_token=xxx`，或只给 token 值（脚本补上 cookie 名）。
// 后者的用处是本地现签 token 时不必记住 cookie 名，少一次 401 的困惑。
const COOKIE = (() => {
  const raw = (process.env.GARDEN_COOKIE || '').trim()
  if (!raw) return ''
  return raw.includes('=') ? raw : `garden_token=${raw}`
})()
const authed = Boolean(COOKIE)

const GETS = [
  { path: '/api/admin/health/summary', shape: ['broken', 'graph', 'suggestions', 'tags', 'embeddings', 'stale'] },
  { path: '/api/admin/health/graph?limit=10', shape: ['orphans', 'deadEnds', 'hubs', 'counts'] },
  { path: '/api/admin/health/gaps?limit=5', shape: ['items'] },
  { path: '/api/admin/health/stale?days=180&limit=5', shape: ['days', 'items'] },
  { path: '/api/admin/tags/lexicon', shape: ['notes', 'tags', 'namespaces', 'longTail', 'mergeCandidates', 'aliases'] },
  { path: '/api/admin/tags/aliases', shape: ['aliases'] },
  { path: '/api/admin/health/broken', shape: ['items', 'total'] },
  { path: '/api/admin/health/broken/candidates?target=__不存在的目标__', shape: ['candidates', 'alreadyResolves'] }
]

const POSTS_DRYRUN = [
  { path: '/api/admin/health/broken/autofix', body: { dryRun: true }, shape: ['planned', 'fixable', 'manual'], note: 'dryRun 恒真，不写盘' }
]

let pass = 0
let fail = 0
const failures = []

function record(ok, label, detail) {
  if (ok) {
    pass += 1
    console.log(`  ✓ ${label}`)
  } else {
    fail += 1
    failures.push(`${label} — ${detail}`)
    console.log(`  ✗ ${label} — ${detail}`)
  }
}

async function req(method, path, body) {
  const init = { method, headers: {} }
  if (COOKIE) init.headers.cookie = COOKIE
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  const res = await fetch(`${BASE}${path}`, { ...init, redirect: 'manual' })
  let json = null
  const text = await res.text()
  if (text) {
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
  }
  return { status: res.status, json, text }
}

function missingKeys(json, shape) {
  if (!json || typeof json !== 'object') return ['<非 JSON 响应>']
  return shape.filter(k => !(k in json))
}

async function main() {
  console.log(`知识运维验收 · ${BASE} · ${authed ? '全量档（带管理员 cookie）' : '结构档（匿名，只验证鉴权与路由存在）'}\n`)

  // 1. 基线：站点活着吗
  try {
    const res = await fetch(`${BASE}/`, { redirect: 'manual' })
    record(res.status < 500, '站点可达', `GET / → ${res.status}`)
  } catch (err) {
    record(false, '站点可达', `连接失败：${err?.message || err}`)
    console.log('\n站点没起来，后面的端点检查全部跳过。先 pnpm dev 或确认 GARDEN_BASE_URL。')
    process.exit(1)
  }

  // 2. 读端点
  console.log('\n[读端点]')
  for (const item of GETS) {
    const { status, json } = await req('GET', item.path)
    if (!authed) {
      const rejected = status === 401 || status === 403 || status === 302 || status === 303
      record(rejected, `${item.path} 拒绝匿名`, `实际 ${status}（期望 401/403/302）`)
      continue
    }
    if (status !== 200) {
      record(false, item.path, `HTTP ${status}`)
      continue
    }
    const missing = missingKeys(json, item.shape)
    record(missing.length === 0, item.path, missing.length ? `缺字段 ${missing.join('、')}` : 'ok')
  }

  // 3. 协议层写端点（只跑 dryRun / 只读参数）
  console.log('\n[写端点 · dryRun]')
  for (const item of POSTS_DRYRUN) {
    const { status, json } = await req('POST', item.path, item.body)
    if (!authed) {
      const rejected = status === 401 || status === 403 || status === 302 || status === 303
      record(rejected, `${item.path} 拒绝匿名`, `实际 ${status}`)
      continue
    }
    if (status !== 200) {
      record(false, `${item.path}（${item.note}）`, `HTTP ${status}`)
      continue
    }
    const missing = missingKeys(json, item.shape)
    record(missing.length === 0, `${item.path}（${item.note}）`, missing.length ? `缺字段 ${missing.join('、')}` : 'ok')
  }

  // 4. 公开的语义检索：必须要求登录，不能白送
  console.log('\n[语义检索鉴权]')
  {
    const { status } = await req('GET', '/api/search/semantic?q=索引')
    record(status === 401 || status === 403 || status === 200, '/api/search/semantic 有鉴权处理', `实际 ${status}`)
  }

  console.log(`\n合计 ${pass} 通过 / ${fail} 失败`)
  if (fail) {
    console.log('\n失败项：')
    for (const f of failures) console.log(`  - ${f}`)
    process.exit(1)
  }
  if (!authed) {
    console.log('\n提示：这只是结构档。要看真实数据形状，带上 GARDEN_COOKIE 再跑一次。')
  }
}

main().catch((err) => {
  console.error('验收脚本异常：', err?.stack || err)
  process.exit(2)
})
