/**
 * 滚动位置记忆 —— 修的是"从详情返回列表回到顶部"这个老毛病。
 *
 * 为什么浏览器自带的 history.scrollRestoration 不管用：
 *   本站的滚动容器是 <main data-scroll-root class="overflow-y-auto">，不是 window。
 *   浏览器恢复的是文档滚动位置（永远是 0），自绘容器它管不到；而列表数据又在
 *   页面卸载时被销毁重建，恢复时机更晚。所以这里自己做：
 *   记住 scrollTop + 当前列表 key（path+query），下次挂载时在数据渲染完的下一帧写回去。
 *
 * 为什么用模块级 Map 而不是 useState：
 *   滚动位置是纯客户端、纯会话内的短期状态，没有进 SSR payload 的必要；
 *   放模块作用域可以完全避开序列化/水合往返，也不受 payload 冲洗的影响。
 *
 * ⚠️ 另一个已经踩过的坑：滚动容器 main[data-scroll-root] 属于**骨架**，跨路由不销毁。
 *   如果 attach 返回的解绑函数没人调用，离开列表页时那个监听还在，详情页把 scrollTop
 *   归零时就会把「返回位置」改写成 0 —— 表现成"记忆完全失效"。所以调用方必须
 *   onBeforeUnmount(解绑)，见 app/components/v2/NoteList.vue。
 */
const MAX_KEYS = 24

type Pool = { hits: Map<string, number>; order: string[] }

const POOLS = new Map<string, Pool>()

const poolOf = (scope: string): Pool => {
  let pool = POOLS.get(scope)
  if (!pool) {
    pool = { hits: new Map(), order: [] }
    POOLS.set(scope, pool)
  }
  return pool
}

export const useScrollMemory = (scope: string) => {
  const pool = poolOf(scope)

  const keyOf = (extra = '') => {
    const route = useRoute()
    return `${route.path}?${JSON.stringify(route.query)}${extra}`
  }

  const remember = (key: string, top: number) => {
    if (!Number.isFinite(top)) return
    pool.hits.set(key, Math.max(0, Math.round(top)))
    const idx = pool.order.indexOf(key)
    if (idx >= 0) pool.order.splice(idx, 1)
    pool.order.push(key)
    while (pool.order.length > MAX_KEYS) {
      const dead = pool.order.shift()
      if (dead) pool.hits.delete(dead)
    }
  }

  const recall = (key: string) => pool.hits.get(key) ?? 0

  /** 把元素滚到记住的位置；返回是否真的恢复过 */
  const restore = async (el: HTMLElement | null, key: string) => {
    if (!el) return false
    const top = recall(key)
    if (!top) return false
    await nextTick()
    // 两帧：一帧给数据渲染，一帧给浏览器布局结算
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    el.scrollTop = top
    return el.scrollTop > 0
  }

  /**
   * 就地绑定：滚动时（节流到一帧）持续记录，**只记人手动出来的滚动**。
   *
   * 为什么要手势门控：main[data-scroll-root] 是骨架里的常驻容器，离开列表页时
   * Nuxt 会把它的 scrollTop 归零；如果照单全收，这一下就把"返回位置"改写成 0，
   * 表现成记忆完全失效（实测 hits 从 480 变 0）。程序化滚动不是用户意图，
   * 一律不记；只有最近 400ms 内有过 wheel / 触摸滑动 / 键盘动作才算。
   *
   * 另外刚挂载的头 250ms 也不记：容器被创建时的那次归零事件同样不该记账。
   */
  const attach = (el: HTMLElement | null, key: string) => {
    if (!el) return () => {}
    let ticking = false
    let lastGesture = 0
    const settleUntil = performance.now() + 250
    const mark = () => { lastGesture = performance.now() }
    // 只认「滚动意图」本身：wheel / 触摸滑动 / 键盘。
    // 不要把 pointerdown 算进来 —— 点开一篇笔记也会 pointerdown，随后路由把
    // scrollTop 归零，那一下就会被当成用户滚动记成 0，把真实位置冲掉（实测过）。
    const gestures: (keyof HTMLElementEventMap)[] = ['wheel', 'touchmove', 'keydown']
    for (const ev of gestures) el.addEventListener(ev, mark, { passive: true, capture: true })

    const onScroll = () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(() => {
        ticking = false
        const now = performance.now()
        if (now < settleUntil) return
        if (now - lastGesture > 400) return
        remember(key, el.scrollTop)
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      el.removeEventListener('scroll', onScroll)
      for (const ev of gestures) el.removeEventListener(ev, mark, { capture: true })
    }
  }

  return { keyOf, remember, recall, restore, attach }
}
