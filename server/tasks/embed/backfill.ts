import { backfillEmbeddings, EMBED_DIM, EMBED_MODEL } from '../../utils/embedding'
import { recordAudit } from '../../utils/audit-log'

/** 每轮回填的篇数：单次进度条式推进，避免一个 task 长时间独占事件循环 */
const BATCH = 200
/** 最多跑几轮：20 × 200 = 4000 篇，覆盖当前全库（2378）且有富余 */
const MAX_ROUNDS = 20

/**
 * 定时向量回填：`npx nuxi task run embed:backfill`
 *
 * 增量语义：已有向量且内容未变的笔记直接跳过（见 embedding.ts 的 hash 比对），
 * 所以这个任务每天跑一次的成本随「当天改动的笔记数」增长，而不是随全库规模增长。
 *
 * 与 `POST /api/admin/embeddings/backfill` 的分工：端点给人手动点（有 limit 上限、立刻返回），
 * 这个任务负责把剩下的清干净（循环到 remaining = 0 或达到轮次上限）。
 */
export default defineTask({
  meta: {
    name: 'embed:backfill',
    description: '增量刷新本地向量索引（新增/改过的笔记），循环推进到清空'
  },
  async run() {
    const total = { scanned: 0, written: 0, skipped: 0, failed: 0 }
    let remaining = 0

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const r = await backfillEmbeddings({ limit: BATCH })
      total.scanned += r.scanned
      total.written += r.written
      total.skipped += r.skipped
      total.failed += r.failed
      remaining = r.remaining
      if (!r.scanned || remaining <= 0) break
    }

    if (total.written > 0) {
      await recordAudit({
        slug: '*',
        action: 'embed-backfill',
        detail: { ...total, remaining, model: EMBED_MODEL, dim: EMBED_DIM, via: 'task' }
      })
    }

    console.log(
      `[garden] task embed:backfill 完成：${EMBED_MODEL}/${EMBED_DIM} 写入 ${total.written}，` +
        `跳过 ${total.skipped}，失败 ${total.failed}，剩余 ${remaining}`
    )

    return { result: { ...total, remaining, model: EMBED_MODEL, dim: EMBED_DIM } }
  }
})
