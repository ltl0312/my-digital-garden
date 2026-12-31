#!/usr/bin/env node
/**
 * 冷备还原：把 scripts/backup.mjs 产出的目录写回数据库与笔记库。
 *
 *   node scripts/restore.mjs data/backups/cli/20261125-191400 --yes
 *   node scripts/restore.mjs <目录> --yes --db-only
 *   node scripts/restore.mjs <目录> --yes --vault-only [--prune]
 *
 * 这是**破坏性**操作，必须显式带 --yes：
 *   --db-only   只还原数据库（pg_restore --clean --if-exists，先删同名对象再建）
 *   --vault-only 只还原笔记库
 *   --prune     笔记库还原时删除备份里不存在的文件（默认只覆盖、不删）
 *
 * 退出码：0 成功；1 参数/环境错误；2 还原失败。
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const ROOT = process.cwd()
const VAULT_DIR = path.join(ROOT, 'content', 'vault')
const ENV_FILE = path.join(ROOT, '.env')

function parseArgs(argv) {
  const out = { dir: '', yes: false, dbOnly: false, vaultOnly: false, prune: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--yes') out.yes = true
    else if (a === '--db-only') out.dbOnly = true
    else if (a === '--vault-only') out.vaultOnly = true
    else if (a === '--prune') out.prune = true
    else if (a === '--help' || a === '-h') out.help = true
    else if (a.startsWith('--')) {
      console.error(`未知参数：${a}`)
      out.help = true
    } else if (!out.dir) out.dir = a
  }
  return out
}

/**
 * libpq（pg_restore）不认 Prisma 的 URL 查询串（`?schema=public`），剥掉 Prisma 专有参数。
 */
function libpqUrl(url) {
  try {
    const u = new URL(url)
    for (const k of ['schema', 'connection_limit', 'pool_timeout', 'pgbouncer', 'statement_cache_size']) {
      u.searchParams.delete(k)
    }
    return u.toString()
  } catch {
    return url
  }
}

async function readDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  let raw = ''
  try {
    raw = await fs.readFile(ENV_FILE, 'utf8')
  } catch {
    return ''
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*DATABASE_URL\s*=\s*(.+)\s*$/.exec(line)
    if (!m) continue
    let v = m[1].trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1)
    }
    return v
  }
  return ''
}

async function countFiles(dir) {
  let n = 0
  const walk = async (d) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const full = path.join(d, e.name)
      if (e.isDirectory()) await walk(full)
      else if (e.isFile()) n += 1
    }
  }
  await walk(dir)
  return n
}

async function listFiles(dir, base = dir, acc = []) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) await listFiles(full, base, acc)
    else if (e.isFile()) acc.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return acc
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || !args.dir) {
    console.log('用法：node scripts/restore.mjs <备份目录> --yes [--db-only|--vault-only] [--prune]')
    return 1
  }

  const src = path.resolve(ROOT, args.dir)
  const metaFile = path.join(src, 'meta.json')
  let meta
  try {
    meta = JSON.parse(await fs.readFile(metaFile, 'utf8'))
  } catch {
    console.error(`✗ ${src} 不是有效的备份目录（缺 meta.json）`)
    return 1
  }

  const doDb = !args.vaultOnly && Boolean(meta.db)
  const doVault = !args.dbOnly && Boolean(meta.vault)

  console.log('即将还原：')
  console.log(`  备份时间 ${meta.createdAt}  (v${meta.appVersion})`)
  if (doDb) console.log(`  数据库   pg_restore --clean --if-exists  ← db.dump (${(meta.db.bytes / 1048576).toFixed(1)}MB)`)
  if (doVault) console.log(`  笔记库   ${meta.vault.files} 个文件 → content/vault${args.prune ? '（--prune：会删除备份中不存在的文件）' : '（只覆盖，不删除）'}`)
  if (!doDb && !doVault) {
    console.error('✗ 没有可还原的内容（备份里既没有 db 也没有 vault，或参数把两边都排除了）')
    return 1
  }

  if (!args.yes) {
    console.error('\n✗ 破坏性操作，需要显式确认：在命令末尾加 --yes')
    return 1
  }

  if (doDb) {
    const url = await readDatabaseUrl()
    if (!url) {
      console.error('✗ 找不到 DATABASE_URL（.env 里没有，也没导出到环境变量）')
      return 1
    }
    try {
      await run(
        'pg_restore',
        ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--dbname', libpqUrl(url), path.join(src, 'db.dump')],
        { maxBuffer: 64 * 1024 * 1024 }
      )
      console.log('✓ 数据库已还原')
    } catch (err) {
      // pg_restore 对「对象不存在」之类的告警也会返回非零，这里按 stderr 判断真实失败
      const stderr = String(err?.stderr || '')
      const fatal = /error:|FATAL|does not exist in the database/i.test(stderr) && !/warning:/i.test(stderr)
      if (fatal) {
        console.error('✗ pg_restore 失败：', stderr.split('\n').slice(0, 8).join('\n'))
        return 2
      }
      console.log('✓ 数据库已还原（有非致命告警，已忽略）')
    }
  }

  if (doVault) {
    const vaultSrc = path.join(src, 'vault')
    try {
      await fs.cp(vaultSrc, VAULT_DIR, { recursive: true, force: true })
      console.log('✓ 笔记库已覆盖还原')
      if (args.prune) {
        const keep = new Set(await listFiles(vaultSrc))
        const now = await listFiles(VAULT_DIR)
        let removed = 0
        for (const rel of now) {
          if (keep.has(rel)) continue
          await fs.rm(path.join(VAULT_DIR, rel), { force: true })
          removed += 1
        }
        console.log(`✓ 已删除备份中不存在的文件 ${removed} 个`)
      }
    } catch (err) {
      console.error('✗ 笔记库还原失败：', err?.message || err)
      return 2
    }
    const total = await countFiles(VAULT_DIR)
    console.log(`  当前 content/vault 共 ${total} 个文件`)
  }

  console.log('\n还原完成。应用侧请重启服务，让 Prisma 连接与页面缓存重建。')
  return 0
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('还原异常：', err?.stack || err)
    process.exit(2)
  })
