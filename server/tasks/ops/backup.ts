import { createBackup, listBackups, pruneBackups } from '../../utils/backup'

/**
 * 定时冷备：每天 04:20 生成一份应用内 .gmz 备份，并把超出保留份数的老备份清掉。
 *
 * 与 scripts/backup.mjs 的分工：
 *   ops:backup  应用内 .gmz（vault.gmz + meta.json + db.json 逻辑快照），建在 data/backups 里，可 diff、可在线还原
 *   scripts/backup.mjs  物理冷备（pg_dump custom 转储 + vault 原文件），适合整机重装
 *
 * body 可传 `{ keep?: number, actor?: string }`，手动触发时用来覆盖保留份数。
 */
export default defineTask({
  meta: {
    name: 'ops:backup',
    description: '应用内 .gmz 备份 + 按保留份数清理旧备份'
  },
  async run({ payload }: { payload?: { keep?: number; actor?: string } }) {
    const actor = payload?.actor || 'task:ops:backup'
    const keep = Number.isFinite(payload?.keep) && (payload?.keep as number) > 0 ? Math.min(payload!.keep as number, 200) : undefined

    const started = Date.now()
    const meta = await createBackup({ reason: '定时任务自动备份', actor })
    const pruned = keep ? await pruneBackups(keep) : await pruneBackups()

    return {
      result: {
        ok: true,
        backupId: meta.id,
        archiveBytes: meta.archiveBytes,
        fileCount: meta.fileCount,
        noteCount: meta.noteCount,
        pruned,
        total: (await listBackups()).length,
        elapsedMs: Date.now() - started
      }
    }
  }
})
