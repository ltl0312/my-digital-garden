import { createError, defineEventHandler, readBody } from 'h3'
import { requireAdmin } from '../../../../utils/auth'
import { invalidateGardenCache } from '../../../../utils/cache'
import { applyRewrite, readBrokenReport } from '../../../../utils/broken-links'
import { suggestAutofix } from '../../../../utils/broken-autofix'
import { recordAudit } from '../../../../utils/audit-log'

/**
 * 规则式批量修复：`POST /api/admin/health/broken/autofix`
 *
 * body: `{ dryRun?: boolean, targets?: string[] }`
 *
 * 与 fix.post.ts 的分工：
 *   fix.post.ts     一次一个人工判断（前端逐条点「改写 / 加别名 / 取消链接 / 新建」）
 *   autofix.post.ts 一次把「机器能确定的」全清掉 —— 规则命中唯一目标、且该目标自身可解析
 *
 * 安全性来自「只出唯一解」：suggestAutofix 对每个断链目标最多给一个 to，出现多个同分候选时
 * 标 `ambiguous: true` 直接跳过，绝不猜。ambiguous / 无解的目标原样留给人工，返回在 `skipped` 里。
 *
 * `dryRun` 默认 true：不传就是「让我看看你能自动修哪些」，前端拿这份清单做二次确认后再真跑。
 */
interface AutofixBody {
  dryRun?: unknown
  targets?: unknown
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const body = (await readBody(event).catch(() => null)) as AutofixBody | null
  const dryRun = body?.dryRun !== false

  let targets: string[] = []
  if (Array.isArray(body?.targets)) {
    targets = (body?.targets as unknown[]).filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
  }
  if (!targets.length) {
    const { report, corrupt } = await readBrokenReport()
    if (corrupt) {
      throw createError({
        statusCode: 500,
        message: '巡检结果文件损坏，请重新扫描',
        data: { code: 'HEALTH_FILE_INVALID' }
      })
    }
    targets = (report?.items ?? []).map(i => i.target)
    if (!targets.length) {
      return {
        ok: true,
        dryRun,
        planned: 0,
        fixable: 0,
        manual: 0,
        applied: [],
        skipped: [],
        reason: report ? '巡检报告里没有断链' : '还没有巡检结果，先跑一次扫描'
      }
    }
  }

  const plan = await suggestAutofix({ targets })

  const skipped = plan.suggestions
    .filter(s => s.ambiguous || !s.to)
    .map(s => ({ target: s.target, references: s.references, reason: s.ambiguous ? '多个同分候选，需人工判断' : '没有匹配到目标' }))

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      planned: plan.suggestions.length,
      fixable: plan.fixable,
      manual: plan.manual,
      suggestions: plan.suggestions,
      skipped
    }
  }

  const applied: {
    target: string
    to: string
    rule: string
    changed: number
    failed: { slug: string; message: string }[]
  }[] = []

  for (const s of plan.suggestions) {
    if (s.ambiguous || !s.to) continue
    const outcome = await applyRewrite(s.target, { kind: 'rewrite', to: s.to })
    applied.push({
      target: s.target,
      to: s.to,
      rule: s.rule ?? 'unknown',
      changed: outcome.changed.filter(c => c.replacements > 0).length,
      failed: outcome.failed
    })
    await recordAudit({
      slug: s.to,
      action: 'broken-autofix',
      detail: {
        target: s.target,
        to: s.to,
        rule: s.rule ?? 'unknown',
        changed: outcome.changed.length,
        failed: outcome.failed.length
      }
    })
  }

  if (applied.some(a => a.changed > 0)) invalidateGardenCache()

  return {
    ok: applied.every(a => a.failed.length === 0),
    dryRun: false,
    planned: plan.suggestions.length,
    fixable: plan.fixable,
    manual: plan.manual,
    applied,
    skipped,
    /** 前端据此提示「已自动修复 N 条，重扫确认」 */
    needsRescan: applied.some(a => a.changed > 0)
  }
})
