#!/usr/bin/env node
/**
 * 冷备脚本：一次产出「数据库可还原转储 + 笔记库原文快照 + 清单」。
 *
 *   node scripts/backup.mjs                 # 备份到 data/backups/cli/<时间戳>/
 *   node scripts/backup.mjs --out D:/bk/01 # 指定输出目录
 *   node scripts/backup.mjs --db-only      # 只备份数据库
 *   node scripts/backup.mjs --vault-only   # 只备份笔记库
 *
 * 与应用内的 .gmz 备份（server/utils/backup.ts，含 vault + db.json 逻辑快照）互补：
 *   .gmz      适合「在应用里点一下、回滚到某一版」，走 Prisma 逻辑还原
 *   cli 冷备  适合「整机重装 / 换库 / 出事时没有应用可点」，走 pg_dump 物理转储 + 原文件
 *
 * 退出码：0 成功；1 参数/环境错误；2 备份过程失败。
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
  const out = { out: '', dbOnly: false, vaultOnly: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') out.out = argv[++i] || ''
    else if (a === '--db-only') out.dbOnly = true
    else if (a === '--vault-only') out.vaultOnly = true
    else if (a === '--help' || a === '-h') out.help = true
    else {
      console.error(`未知参数：${a}`)
      out.help = true
    }
  }
  return out
}

/** 读 .env 里的 DATABASE_URL（只取值，永不打印） */
/**
 * libpq（pg_dump / pg_restore）不认 Prisma 的 URL 查询串：`?schema=public` 会直接报
 * invalid URI query parameter。剥掉 Prisma 专有参数，只留 libpq 认得的（sslmode 等）。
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

function stamp() {
  const d = new Date()
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

async function dirSize(dir) {
  let total = 0
  let files = 0
  const walk = async (d) => {
    const entries = await fs.readdir(d, { withFileTypes: true })
    for (const e of entries) {
      const full = path.join(d, e.name)
      if (e.isDirectory()) await walk(full)
      else if (e.isFile()) {
        const st = await fs.stat(full)
        total += st.size
        files += 1
      }
    }
  }
  await walk(dir)
  return { bytes: total, files }
}

function human(bytes) {
  const units = ['B', 'KB', 'MB', 'GB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v.toFixed(i === 0 ? 0 : 1)}${units[i]}`
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log('用法：node scripts/backup.mjs [--out <目录>] [--db-only] [--vault-only]')
    return 0
  }

  const target = path.resolve(ROOT, args.out || path.join('data', 'backups', 'cli', stamp()))
  await fs.mkdir(target, { recursive: true })

  const started = Date.now()
  const meta = {
    createdAt: new Date().toISOString(),
    kind: 'cli-cold-backup',
    appVersion: JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8')).version,
    db: null,
    vault: null
  }

  if (!args.vaultOnly) {
    const url = await readDatabaseUrl()
    if (!url) {
      console.error('✗ 找不到 DATABASE_URL（.env 里没有，也没导出到环境变量）')
      return 1
    }
    const dumpFile = path.join(target, 'db.dump')
    try {
      // custom 格式：体积小、可按表选择性还原；还原侧用 pg_restore
      await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '--file', dumpFile, libpqUrl(url)], {
        maxBuffer: 64 * 1024 * 1024
      })
      const st = await fs.stat(dumpFile)
      meta.db = { file: 'db.dump', format: 'pg_dump/custom', bytes: st.size }
      console.log(`✓ 数据库转储 db.dump  ${human(st.size)}`)
    } catch (err) {
      const msg = String(err?.stderr || err?.message || err)
      console.error('✗ pg_dump 失败：', msg.split('\n').slice(0, 6).join('\n'))
      console.error('  提示：PostgreSQL 客户端工具不在 PATH 时，改用应用内备份（POST /api/admin/backups）')
      return 2
    }
  }

  if (!args.dbOnly) {
    const vaultOut = path.join(target, 'vault')
    try {
      await fs.cp(VAULT_DIR, vaultOut, { recursive: true, force: true })
      const { bytes, files } = await dirSize(vaultOut)
      meta.vault = { dir: 'vault', files, bytes }
      console.log(`✓ 笔记库快照 vault/  ${files} 个文件  ${human(bytes)}`)
    } catch (err) {
      console.error('✗ 笔记库复制失败：', err?.message || err)
      return 2
    }
  }

  meta.elapsedMs = Date.now() - started
  await fs.writeFile(path.join(target, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8')

  console.log(`\n备份完成：${target}`)
  console.log(`还原：node scripts/restore.mjs "${target}" --yes`)
  return 0
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('备份异常：', err?.stack || err)
    process.exit(2)
  })
