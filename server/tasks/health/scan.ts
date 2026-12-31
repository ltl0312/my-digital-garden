import { readBrokenReport, scanBrokenLinks, writeBrokenReport } from '../../utils/broken-links'
import { archiveBrokenSnapshot, computeTrend } from '../../utils/health'

/**
 * 定时断链巡检：`npx nuxi task run health:scan`
 *
 * 与 `POST /api/admin/health/broken` 跑的是同一个 scanBrokenLinks()，所以手动扫描与定时扫描
 * 口径完全一致；区别只在入口（HTTP vs cron）与是否自动归档上一次快照。
 *
 * 只写 `data/health/`（报告 + 历史快照），**不碰 vault 文件**：
 * 自动改写笔记必须是人的决定，定时任务只负责把「哪里断了」记下来。
 */
export default defineTask({
  meta: {
    name: 'health:scan',
    description: '断链巡检：扫描全库 wiki 链接，落报告并归档上一次快照'
  },
  async run() {
    const report = await scanBrokenLinks()

    const previous = await readBrokenReport().catch(() => ({ report: null, corrupt: false }))
    if (previous.report) {
      await archiveBrokenSnapshot(previous.report).catch((e) => {
        console.warn('[garden] task health:scan 归档上一次快照失败（不影响本次）', e)
      })
    }

    const payload = { scannedAt: report.scannedAt, items: report.items, total: report.total }
    await writeBrokenReport(payload)

    // 趋势要用「本次 vs 上一次归档」，所以必须在写入之后算
    const trend = await computeTrend(payload).catch(() => null)

    console.log(
      `[garden] task health:scan 完成：扫描 ${report.scanned} 篇，断链 ${report.total} 个` +
        (trend ? `（新增 ${trend.added}，修复 ${trend.fixed}，复发 ${trend.recurring}）` : '')
    )

    return {
      result: {
        scanned: report.scanned,
        total: report.total,
        trend
      }
    }
  }
})
