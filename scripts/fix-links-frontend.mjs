import fs from 'node:fs';

const B = 'E:/Vault/ltl/02-前端/';

// [search, replace] literal pairs; replace may be plain text (drops the wiki link)
const plan = {
  'Angular/Angular-路由导航生命周期与守卫体系.md': [
    ['[[Angular-路由（专题索引）]]', '[[Angular-路由]]'],
  ],
  'Angular/Angular-路由懒加载与分包性能排查.md': [
    ['[[Angular-路由（专题索引）]]', '[[Angular-路由]]'],
  ],
  'React/React-状态管理与不可变更新.md': [
    ['[[React-Hooks-基础与依赖数组]]', '[[React-Hooks规则与依赖]]'],
    ['[[React-渲染与协调机制]]', '[[React-重渲染机制与memo浅比较]]'],
    ['[[React-Context与状态共享]]', 'React Context 与状态共享'],
    ['[[React-并发特性与Transition]]', '[[React-Suspense与Transition]]'],
    ['[[前端-不可变数据与结构化克隆]]', '[[React-不可变更新与状态落位实战]]'],
    ['[[JavaScript-闭包与引用相等]]', '[[React-Hooks闭包陷阱与依赖数组]]'],
  ],
  'Web-API/Web-API-Fetch请求生命周期与AbortController.md': [
    ['[[Web-API-EventSource与SSE]]', '[[Web-API-WebSocket与SSE]]'],
    ['[[Web-API-WebSocket与实时通信]]', '[[Web-API-WebSocket与SSE]]'],
    ['[[前端安全-CORS与预检请求]]', 'CORS 与预检请求（见 10-网络与协议）'],
    ['[[浏览器缓存-Cache-Control与强缓存协商缓存]]', '[[HTTP-缓存机制与协商缓存]]'],
    ['[[前端-ServiceWorker与离线缓存]]', '[[跨端与PWA-Service-Worker生命周期与缓存策略]]'],
    ['[[前端-性能指标与LCP优化]]', '[[性能-LCP与INP与CLS调优]]'],
    ['[[前端-长任务与主线程阻塞]]', '[[浏览器渲染-长任务切片与INP]]'],
    ['[[Chrome-DevTools-Network面板实战]]', 'Chrome DevTools Network 面板实战'],
    ['[[Chrome-DevTools-Performance面板实战]]', 'Chrome DevTools Performance 面板实战'],
    ['[[Chrome-DevTools-Memory与堆快照]]', '[[前端-内存泄漏与调试]]'],
    ['[[Lighthouse-性能评分与诊断]]', '[[浏览器渲染-Web-Vitals与性能优化]]'],
    ['[[Node-undici与fetch实现]]', 'Node undici 与 fetch 实现'],
    ['[[HTTP-状态码语义与幂等性]]', 'HTTP 状态码语义与幂等性'],
    ['[[HTTP-幂等性与重试策略]]', 'HTTP 幂等性与重试策略'],
  ],
  '前端工程化/前端工程化-pnpm-workspace依赖提升.md': [
    ['[[前端工程化-ESM与CJS互操作]]', '[[构建工具-ESM与CJS互操作]]'],
    ['[[前端工程化-供应链与SRI]]', '[[前端安全-供应链与SRI]]'],
  ],
};

let total = 0;
for (const [rel, pairs] of Object.entries(plan)) {
  const p = B + rel;
  if (!fs.existsSync(p)) { console.log('MISSING_FILE ' + rel); continue; }
  const src = fs.readFileSync(p, 'utf8');
  let out = src;
  let n = 0;
  for (const [a, b] of pairs) {
    const c = out.split(a).length - 1;
    if (c > 0) { out = out.split(a).join(b); n += c; }
    else console.log('NOT_FOUND_IN_FILE ' + rel + ' :: ' + a);
  }
  if (out !== src) { fs.writeFileSync(p, out, 'utf8'); }
  total += n;
  console.log('FIXED ' + rel + ' replacements=' + n);
}
console.log('TOTAL_REPLACEMENTS=' + total);
