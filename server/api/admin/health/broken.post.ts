import { createError, defineEventHandler } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { readBrokenReport, scanBrokenLinks, writeBrokenReport } from '../../../utils/broken-links'
import { archiveBrokenSnapshot } from '../../../utils/health'

/**
 * 断链巡检：`POST /api/admin/health/broken`
 *
 * 扫全库已发布笔记的 wiki 链接（`[[target]]` / `[[target|显示名]]`），
 * 用三级解析（精确 slug → basename → aliases）判定目标是否存在，
 * 把**解析失败**的目标汇总成 { target, count, sources } 落到 data/health/broken.json。
 *
 * 扫描本体在 server/utils/broken-links.ts 的 scanBrokenLinks()（定时任务跑同一份），
 * 解析口径也在那里（巡检 / 修复 / 候选推荐三方共用）。
 *
 * 为什么不建表：这是可随时重算的派生视图（一次全量扫描 ≈ 若干次批量 IN 查询），
 * 建表就要引入迁移与「链接变化后如何失效」的一致性问题；json 文件足够，
 * 且不碰 schema —— 手写迁移里的 GIN trgm 索引一旦被 migrate diff 判成「多余」，
 * 全站搜索会瞬间从索引扫描退化成全表扫描。
 */

export default defineEventHandler(async (event) => {
  // 双重门：全局中间件对 /api/admin/* 的非只读方法已要求管理身份，
  // 这里再显式校验一次（接口自身的门不依赖中间件配置）
  await requireAdmin(event)

  const report = await scanBrokenLinks()

  // 覆盖前先把上一次报告归档成快照（趋势/复发检测靠它；只保留最近 60 份）
  const previous = await readBrokenReport().catch(() => ({ report: null, corrupt: false }))
  if (previous.report) {
    await archiveBrokenSnapshot(previous.report).catch((e) => {
      console.warn('[garden] health: 归档上一次快照失败（不影响本次巡检）', e)
    })
  }

  try {
    await writeBrokenReport({ scannedAt: report.scannedAt, items: report.items, total: report.total })
  } catch (e) {
    console.error('[garden] health: 断链巡检结果写入失败', e)
    // 扫描本身已经成功，但结果没落盘 = GET 读到的仍是上一次的快照。
    // 这里如实报错，不让前端以为「刚刚扫过了、一切正常」。
    throw createError({
      statusCode: 500,
      message: '断链巡检结果写入失败',
      data: { code: 'HEALTH_WRITE_FAILED' }
    })
  }

  console.log(
    `[garden] health: 断链巡检完成，扫描 ${report.scanned} 篇（跳过模板 ${report.skippedSources} 篇），断链目标 ${report.total} 个`
  )
  return {
    ok: true,
    scannedAt: report.scannedAt,
    total: report.total,
    scanned: report.scanned,
    skippedSources: report.skippedSources
  }
})
