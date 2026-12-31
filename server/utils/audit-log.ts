import { prisma } from './db'

/**
 * 内容变更审计 —— 所有「直接改 vault 文件 / 改领域标签」的动作都从这里留一行。
 *
 * 为什么单独抽一层而不是各处直接 prisma.editAudit.create：
 *   ① 审计写入**永远不能把主流程打断**（写盘已经成功了，审计失败不该让用户看到 500），
 *      所以统一在这里吞异常并打日志；
 *   ② action 的取值集中在一处，前端筛选与统计才有稳定的枚举；
 *   ③ detail 里不允许塞正文（会把库撑爆），这里做一次长度兜底。
 */

/** 审计动作枚举（前端筛选与遗留兼容都读这个） */
export const AUDIT_ACTIONS = [
  'review', // 建议审核通过
  'review-revert', // 撤销一次审核
  'broken-fix', // 断链单个修复
  'broken-autofix', // 断链规则批量修复
  'patch', // 笔记元数据 PATCH
  'alias', // 标签同义词映射变更
  'embed-backfill', // 向量回填
  'restore' // 备份恢复
] as const

export type AuditAction = (typeof AUDIT_ACTIONS)[number]

export interface AuditInput {
  slug: string
  action: AuditAction | string
  actor?: string | null
  detail?: Record<string, unknown>
}

/** detail 单值最大序列化长度：审计是追踪用的，不需要保全整篇正文 */
const DETAIL_MAX = 4000

export function recordAudit(input: AuditInput): Promise<void> {
  // 故意不 await 到调用方：审计是旁路，慢一点不影响主流程；
  // 但这里仍然返回 Promise，测试脚本可以 await 它确认写入。
  const run = async () => {
    let detail: Record<string, unknown> = input.detail ?? {}
    try {
      const raw = JSON.stringify(detail)
      if (raw.length > DETAIL_MAX) {
        detail = { truncated: true, preview: raw.slice(0, DETAIL_MAX) }
      }
    } catch {
      detail = { unserializable: true }
    }
    await prisma.editAudit.create({
      data: {
        slug: input.slug,
        action: String(input.action),
        actor: input.actor ?? null,
        detail: detail as never
      }
    })
  }
  return run().catch((e) => {
    console.warn('[garden] 审计写入失败：', (e as Error)?.message || e)
  })
}

/** 最近 N 条审计（管理后台展示用） */
export async function recentAudits(opts: { limit?: number; slug?: string; action?: string } = {}) {
  const limit = Math.min(Math.max(1, opts.limit ?? 50), 500)
  return prisma.editAudit.findMany({
    where: {
      ...(opts.slug ? { slug: opts.slug } : {}),
      ...(opts.action ? { action: opts.action } : {})
    },
    orderBy: { createdAt: 'desc' },
    take: limit
  })
}
