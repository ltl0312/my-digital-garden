# 拾光 V2：交互与操作逻辑重构 —— 实施说明

> 对应方案：`docs/app-v2-plan.md`（已与用户对齐 5 项）
> 主题皮肤（正交轴）：`docs/theme-aurora.md`
> 本文件记录**实际交付**：文件清单、功能增删、性能实测、踩坑、已知限制、回滚。

---

## 0. 一句话结论

版本轴（`html[data-app="v1"|"v2"]`）+ 皮肤轴（`html[data-skin="dawn"|"aurora"]`）+ 明暗轴（`html.dark`）三轴正交、任意组合，
V1 是**原 `layouts/default.vue` 整体搬进 `AppShellV1.vue`** 得到的同一份代码（不是"改回去"），V2 是新骨架；
一键切换不重载页面、不丢路由/滚动/草稿。
四套验收脚本在 prod 产物上全绿：`v2-verify 24/24`、`skin-verify 28/28`、`e4-check 49/49`、`e4-regression 44/44`。

> ⚠️ **本文档 §1–§9 描述的是被否决的「V2 全量重构」，当前线上代码不是它。**
> 第一批实际落地的是「切换骨架 + 方案 A（`v2-minimal`）」：`app/layouts/default.vue` 挂 `AppShellMinimal`
> 而不是 `AppShellV2`，`AppShellV2.vue` + `V2BottomNav.vue` 是**零挂载的死代码**。
> 现状与本批验收证据见文末 **§10 现状更正**。

---

## 1. 三轴模型

| 轴 | HTML 载体 | 持久化 | 控制面 | 实现层 |
| --- | --- | --- | --- | --- |
| 界面版本 | `html[data-app]` | `localStorage['garden-app-version']` + cookie 同名 | RailNav 无；顶栏 `AppVersionToggle`、移动端用户菜单、`/admin` 外观卡片 | **组件层**（两份骨架 + 分发器） |
| 皮肤 | `html[data-skin]` | `localStorage['garden-skin']` | RailNav 星标按钮、顶栏 `SkinToggle`、移动端用户菜单、`/admin` 外观卡片 | **CSS 层**（`skin-aurora.css` 全量令牌覆写） |
| 明暗 | `html.dark` | `localStorage['theme']` | RailNav 月亮/太阳、移动端用户菜单、`/admin` 外观卡片 | CSS 层（`main.css` 的 `.dark`） |

**为什么版本轴放在组件层而不是 CSS 层**：V1/V2 的差别是信息架构与操作路径（搜索从"回车提交"变"每键即时"、
列表从分页变无限滚动+多选、详情右栏从目录卡变检视器、移动端从顶栏菜单变底栏 + 上滑面板），
这些不是令牌能表达的。皮肤轴才是纯 CSS。

**为什么 V1 是搬家而不是复制**：`git mv app/layouts/default.vue app/components/AppShellV1.vue`，只改一处
（`<NuxtPage />` → `<slot />`），因此 V1 的 DOM、类名、交互、快捷键与重构前逐字节一致；
`app/layouts/default.vue` 变成 9 行分发器。

```vue
<!-- app/layouts/default.vue -->
<template>
  <AppShellV2 v-if="isV2"><slot /></AppShellV2>
  <AppShellV1 v-else><slot /></AppShellV1>
</template>
```

**SSR 一致性（关键）**：版本存在 localStorage 里，服务端读不到 → 会先渲 V1 再切 V2，用户能看到闪动。
所以 `useAppVersion` 同时写一个 cookie（`garden-app-version`，path=/，1 年，samesite=lax），
并在 SSR 时用 `useRequestHeaders(['cookie'])` 解析初始值；`nuxt.config.ts` 的 FOUC 内联脚本再按 localStorage
写一次 `data-app`，保证首帧就是正确骨架。

---

## 2. 文件级改动清单

### 新增

| 文件 | 作用 |
| --- | --- |
| `app/components/AppShellV2.vue` | V2 三区骨架：顶栏（玻璃 #1）+ 命令栏 + 外观区 + 新建菜单 + 用户菜单；左 RailNav（≥lg）；目录树抽屉（`ContextSidebar`，宽 288，窄屏覆盖式）；`main[data-scroll-root]`；`InspectorPanel`；`V2BottomNav`；全局浮层（`ClientOnly`）与 `#shell-header-actions` 锚点 |
| `app/components/AppVersionToggle.vue` | 一键切版本胶囊（Layers 图标 + 当前版名 + v2 时 1.5px accent 圆点） |
| `app/components/v2/OmniBar.vue` | 命令栏：即时搜索（输入即筛）+ 5 条命令（新建/分类/切皮肤/切明暗/切版本），↑↓/Enter/Esc，`/` 全局聚焦，底部键盘提示条 |
| `app/components/v2/NoteList.vue` | V2 列表：即时过滤（防抖 110ms、上限 24）+ 无限滚动 + j/k/Enter/x 键盘 + 多选批量改成熟度 + 位置记忆 + 悬停预热 |
| `app/components/v2/InspectorPanel.vue` | 检视器（≥1280 常驻 268px）：从渲染后的 DOM 派生大纲、MutationObserver 重建、scroll-spy、阅读进度、回到顶部 |
| `app/components/v2/V2BottomNav.vue` | 移动端底栏 4 键（首页/笔记/搜索/我的）+ 上滑面板（皮肤/明暗/版本/后台/退出），编辑态自动隐藏，含 `safe-area-inset-bottom` |
| `app/composables/useAppVersion.ts` | 版本状态机：SSR cookie 读、`setAppVersion` 前跑 flusher（草稿 flush）、View Transition / class 过渡二选一、滚动位置带回 |
| `app/composables/useScrollMemory.ts` | 位置记忆：模块级 `Map` 池（不进 SSR payload）、**手势门控**（只记 wheel/touchmove/keydown 之后的滚动）、LRU 24 键 |
| `app/composables/useSearchIndex.ts` | 全库轻量索引：`/api/vault/tree` → 显式栈 + 空闲帧切片构建（每片 240 节点），三档评分（标题前缀 100 / 标题含 80−下标 / 路径 40） |
| `app/composables/useEditorState.ts` | `editorOpen` 单源（V1/V2 共用 `shell-editor-open`），避免底栏在编辑态不隐藏 |
| `app/assets/css/app-v2.css` | V2 专属结构与动效（全部以 `html[data-app="v2"]` 开头），含顶栏玻璃、页面淡入、进度条、浮动条窄屏适配、打印/减少动效降级 |
| `scripts/acceptance/v2-verify.mjs` | 24 项 V2 验收（见 §7） |
| `scripts/acceptance/perf-probe.mjs` | 性能探针（cold / 列表→详情 / 返回 / 滚动 / 输入，`node ... v1\|v2`） |

### 移动 / 改名

| 变更 | 说明 |
| --- | --- |
| `app/layouts/default.vue` → `app/components/AppShellV1.vue` | `git mv`；仅 `<NuxtPage />` → `<slot />`，另加 `data-shell="v1"` 与版本切换入口三处 |
| `app/components/v2/NoteListV2.vue` → `app/components/v2/NoteList.vue` | 目录名已带 `v2/` 前缀，文件名再重复会让 Nuxt 自动导入名变成 `V2NoteListV2` |

### 修改（15 个文件，+320 / −39 行）

`app/assets/css/main.css`（reduced-motion 修复 + `--surface-glass` / `--growing-ink`）、`app/components/RailNav.vue`（aria + 皮肤入口）、
`app/components/BottomTabBar.vue`、`app/components/ConfirmHost.vue`、`app/components/ImportDialog.vue`、
`app/components/StatusBadge.vue`、`app/components/TocRail.vue`、`app/composables/useDraft.ts`（内存暂存）、
`app/composables/useTheme.ts`（单源）、`app/pages/admin.vue`（外观卡片 + 旋钮）、`app/pages/notes/[...slug].vue`（保留上一屏 + 草稿恢复 + 进度条）、
`app/pages/notes/index.vue`（V2 分支）、`nuxt.config.ts`（FOUC + css 接线）、`tailwind.config.js`（`rounded` 默认档）。

**`server/` 与 `prisma/` 零改动**（`git status` 可证）。

---

## 3. 功能增删表（含理由）

| # | 变更 | 理由 |
| --- | --- | --- |
| 1 | ➕ 命令栏（OmniBar）替代提交式搜索框 | 旧搜索必须回车，且只搜标题命中后整页刷新列表；命令栏每键就地筛全库索引（实测处理 ≥4ms 级，见 §5 口径），并把"新建/切皮肤/切版本"收进同一入口 |
| 2 | ➕ 列表无限滚动 | 旧版分页要 `router.push` 换页，滚回顶部；无限滚动 + `IntersectionObserver`（rootMargin 320px）保留位置 |
| 3 | ➕ 多选 + 批量改成熟度 | 旧版只能逐篇进详情改；`x` 或勾选框选中后底部浮条一键设幼苗/生长/常青 |
| 4 | ➕ 键盘操作（j/k/Enter/x、`/`、⌘K、⌘B、Esc） | 笔记站是阅读型站点，键盘是最高频的"丝滑"来源 |
| 5 | ➕ 检视器（≥1280） | 旧版右栏是"目录卡 + 属性卡"竖排，正文滚动时目录跟随不顺；检视器从渲染后的 DOM 派生大纲 + scroll-spy + 阅读进度，并**去重**（V2 下隐藏右栏原目录卡，`[data-toc-nav]`） |
| 6 | ➕ 位置记忆 | 旧版从详情返回列表 `scrollTop` 归零（实测 `480 → 0`），是最大体感落差；V2 恢复到原位置（实测 `720 → 720`） |
| 7 | ➕ 悬停预热 | 悬停 90ms 后预热正文接口与路由分包，点击后更快出内容 |
| 8 | ➕ 版本切换入口 3 处 + 外观卡片 | 顶栏胶囊 / 移动端用户菜单 / `/admin`「外观」卡片，桌面与移动端都能一键切 |
| 9 | 🔧 移动端导航：底栏 4 键 + 上滑面板 | 旧版移动端靠顶栏下拉菜单，单手够不到；底栏常驻，触控 ≥44px |
| 10 | 🔧 详情换篇保留上一屏 | 旧版 `resetForSlug()` 会 `note = null`，换篇时正文整块空白（探针实测）；V2 保留上一屏直到新内容到达 |
| 11 | 🔧 切版本不再丢未保存编辑 | `registerVersionFlusher` 在切换前 flush 草稿并内存暂存，新骨架挂载后 `resumeDraftIfAny()` 取回 |
| 12 | ✖ 删除"密度"分段控件（仅 V2） | V2 行高由内容自适应（标题 2 行 + 摘要 + 标签），密度档位与无限滚动/键盘行高冲突；V1 保留 |
| 13 | ➖ 不动 `/admin` 后台面板 | 后台是低频高危区，本次不碰其信息架构 |

---

## 4. 关键交互流程（实现要点）

**R1 列表筛选**：输入 → `term`（输入框即时回显）→ 110ms 合并 → `searchQuery(appliedTerm, 24)` → `rows = hits`；回车提交为 URL 查询（`?q=`）。
命中满 24 条时提示"命中超过 24 条，只列前 24 条"，避免误以为只有 24 篇。

**R2 打开笔记**：行点击 → `open(slug)` → `navigateTo('/notes/<slug>')`；`resetForSlug()` 在 V2 下**不清空** `note`；
`watch(slug)` 期间 `loadingNext=true`，顶部 2px 进度条走 `v2-progress-slide`。

**R3 返回列表**：`NoteList` 卸载时 `unbindScroll?.()`（关键：`main` 是骨架的一部分，跨路由不销毁，不解绑会把详情页归零的滚动记成 0）；
返回后 `restore` 等"可滚动高度就绪 + 连续 2 帧落位"，deadline 1500ms。

**R4 切版本**：`setAppVersion` → `runFlushers()`（草稿 flush + 内存 stash）→ 记 `prevTop` → 换 `data-app` → `restoreScroll(prevTop)`；
过渡优先 `document.startViewTransition`（`prefers-reduced-motion: reduce` 时禁用），否则复用 `.theme-switching` 类过渡（260ms 兜底移除）。
**不做 `location.reload`、不 `:key` 重挂**，因此路由与 history 不变（验收第 4/5/6 项）。

**R5 外观**：`SkinToggle` / `AppVersionToggle` / 明暗按钮 / `/admin` 外观卡片 / 移动端上滑面板，五处入口写同三个 store。

**R6 编辑态**：进入编辑 → `editorOpen` 为真 → 桌面隐藏底栏（`useEditorState` 单源）；切版本时草稿已 flush，回来横幅提示"已恢复未保存的修改"。

---

## 5. 性能实测（prod 产物 + CPU 4× 节流）

命令：`pnpm build` → `node --env-file=.env scripts/start-prod.mjs`（**必须用这个脚本**，直接 `node .output/server/index.mjs` 在 Windows 会 `ERR_INVALID_FILE_URL_PATH`）→
`node scripts/acceptance/perf-probe.mjs v1` / `... v2`（版本是**第一个位置参数**，写环境变量不生效）。

| 指标 | V1 | V2 | 说明 |
| --- | --- | --- | --- |
| FCP | 92–336ms | 84–108ms | 服务端渲染同构，差异在抖动区间 |
| JS（首屏） | 529KB | 497KB | V2 顶栏吸收了原来 `CommandPalette` 的开销 |
| list → detail | 688–800ms | 637–698ms | **未达计划里"≤400ms"**，实得 8–12% |
| detail → list | 2970–3176ms | 374–527ms | 旧版每次返回都重新 SSR 整页列表 |
| 返回后滚动位置 | 720 → **0** | 720 → **720** | 旧版丢位置，V2 恢复 |
| 列表滚动 | 218–222fps | 166–176fps | V2 行更重（勾选位/成熟度/标签/淡入），仍 >120fps |
| 输入（按键→下一帧） | avg 4.2ms | avg 11–34ms | **不可直接比**：V1 的输入框回车才检索，按键期间什么都不做 |

**口径必须说清的三点**

1. `input` 不是同语义指标：V2 每键都在跑就地筛选。筛选函数本身实测 ~4ms；早期 41.7ms 是"字符散落匹配"分支
   （2107 条 × 逐字符扫）导致，已删除该分支，OmniBar 回落到 11.3ms 量级。
2. `list → detail` 的剩余成本主要在正文 markdown 渲染（V1/V2 共用 `ArticleReader`），不在切换。V2 换篇保留上一屏，
   所以**感知**延迟比这个数字小。
3. 滚动帧率下降 20% 是行内容变多换来的信息密度，不是退化到掉帧（longtask 5–6 次、max 93–106ms，集中在镜像路由与列表首屏）。

---

## 6. 踩坑记录（下次别再踩）

| 症状 | 根因 | 修法 |
| --- | --- | --- |
| V2 骨架在、内容区全空、DOM 是 `<notelistv2 list="[object Object]">` | `app/components/v2/*.vue` 的 Nuxt 自动导入名带目录前缀：`V2OmniBar`/`V2InspectorPanel`/`V2NoteList`/`V2BottomNav` | 模板改用带前缀名；文件名去掉重复的 `V2` |
| `/notes` 在 v2 下 500，错误 `Cannot read properties of undefined (reading 'querySelector')` | `NoteList.vue` 里 `watch(..., { immediate: true })` 在 SSR 也执行，回调里访问 `document` | 回调首行 `if (import.meta.server \|\| scrollRestored \|\| !n) return` |
| 切版本后滚动回到顶部 | `main[data-scroll-root]` 跨路由不销毁，`attach()` 的监听没人解绑，详情页归零那次被记账 | `let unbindScroll` + `onBeforeUnmount(unbindScroll)`；再加手势门控 |
| 从详情返回列表位置仍为 0（第二次） | 手势表里含 `pointerdown`，而"点开笔记"本身就是 pointerdown | 手势表收窄为 `['wheel','touchmove','keydown']` |
| 切版本后草稿丢失 | `restoreDraft()` 只在 `watch(slug)` 里调用，重挂时 slug 未变 → 不触发；新实例重新拼键还可能拼成 `:anon` | `useDraft` 加内存暂存 `stash/take`；页面加 `resumeDraftIfAny()` + `watch(note)` 等正文回来再补 |
| 回退按钮点了没反应（`li.click()`） | `data-v2-row` 在 `<li>` 上，点击处理器在内部第 2 个 `button`（第 1 个是勾选框） | 测试点 `button:nth-of-type(2)`；真实用户点标题即可 |
| 位置记忆测出来永远是 0 | 测试写 `el.scrollTop = 360`，但记忆是**手势门控**的 | 测试用 `page.mouse.wheel()` |
| 命令栏里"命令"项被裁掉、点不到 | 结果 `<ul>` 自带 `max-h-[46vh] overflow-y-auto`，命令区在其下方，超出面板被 `overflow-hidden` 裁掉 | 滚动容器上移到面板本身（`max-h-[min(70vh,520px)] overflow-y-auto`）+ 底部键盘提示条 | 
| 面板底部像"透了" | 面板是不透明 `--surface`，只是结果区被裁在面板圆角边界 | 同上一行修法后消失 |
| 手机端标题只剩 1 行、目录芯片占 40% 宽 | 行内 `truncate` + 目录芯片常显 | 标题 `line-clamp-2 sm:truncate`，目录芯片 `hidden sm:inline` |
| 成熟度徽章显示 `seedling` | 直接 `String(maturity).toLowerCase()` | `maturityLabel()` 映射幼苗/生长/常青 |
| `TocRail.vue` 出现 380 行"整文件重写"diff | 用脚本写入时把 CRLF 改成了 LF（仓库无 `.gitattributes`） | 写完用 `git diff --stat` 与 `git diff --ignore-cr-at-eol --stat` 对比；误报就转回 CRLF |
| `pnpm typecheck` 报 `RawNode \| undefined` | `stack.pop()` 可能为空 | `const n = stack.pop(); if (!n) continue` |

---

## 7. 验收证据

所有验收跑在 **prod 产物**（`127.0.0.1:3000`）上，`GARDEN_BASE=http://127.0.0.1:3000`。

| 脚本 | 结果 | 覆盖 |
| --- | --- | --- |
| `scripts/acceptance/v2-verify.mjs` | **24/24 PASS** | 首帧 `data-app`、骨架挂载、三组合（v2+dawn / v2+aurora / v1+aurora）、路由不变、未整页重载（哨兵存活）、history 长度不变、滚动位置、切回 V1、编辑态、草稿恢复、即时过滤、键盘、多选浮条、无限滚动、移动端底栏、`aria`、reduce 无过渡残留、详情返回位置复原、无未捕获 JS 错误 |
| `scripts/acceptance/skin-verify.mjs` | **28/28 PASS** | 皮肤轴全部（见 `docs/theme-aurora.md`） |
| `scripts/acceptance/e4-check.mjs` | **49 项 0 失败** | shell / gesture / 移动端底栏几何 |
| `scripts/acceptance/e4-regression.mjs` | **44 项 0 失败** | 旧版功能回归 |
| `pnpm typecheck` | 仅 3 处**既有**错误 | `app/composables/useFacets.ts:173` TS2321 ×2、`server/api/vault/notes/[...slug].put.ts:23/124`（js-yaml 无声明）；本次未新增 |
| 截图 | `.workbuddy/backups/v2-shots/` 11 张 | v2 × {dawn,aurora} × {light,dark}、两张详情（含检视器）、两张移动端、命令栏、v1 × {dawn,aurora} |

复跑命令：

```bash
pnpm build
node --env-file=.env scripts/start-prod.mjs       # 127.0.0.1:3000
GARDEN_BASE=http://127.0.0.1:3000 node scripts/acceptance/v2-verify.mjs
GARDEN_BASE=http://127.0.0.1:3000 node scripts/acceptance/skin-verify.mjs
GARDEN_BASE=http://127.0.0.1:3000 node scripts/acceptance/e4-check.mjs
GARDEN_BASE=http://127.0.0.1:3000 node scripts/acceptance/e4-regression.mjs
node scripts/acceptance/perf-probe.mjs v2
```

---

## 8. 已知限制

1. **`list → detail` 未达 400ms 目标**（实得 637–698ms）；瓶颈在正文 markdown 渲染（两版共用），要继续压需要改 `ArticleReader` 的渲染策略（如分段渲染/虚拟化），超出本次改动面。
2. **V2 滚动帧率比 V1 低约 20%**（166–176 vs 218–222fps），原因是行内多了勾选位/成熟度/标签与页面淡入；仍 >120fps。
3. **位置记忆按"手势门控"设计**：程序化滚动（如脚本 `scrollTop=`）不会被记录，这是刻意的（否则详情页归零会被误记）。
4. **全库索引上限**：命中列表最多 24 条，更多请回车走全文检索；索引基于 `/api/vault/tree`，新建笔记后需刷新（`garden:new-note` 事件会触发 `retry`）。
5. **检视器仅在 ≥1280px 出现**；1024–1280 之间仍用右栏目录卡（此时 `[data-toc-nav]` 不隐藏）。
6. **版本轴靠 cookie 同步首帧**：禁用 cookie 时首帧会渲 V1 再由客户端翻 V2（会有一次骨架切换）。
7. **`bg-surface/90` 类写法在本仓库无效**（Tailwind 颜色值是 `var()`），已用 `--surface-glass` 真 rgba 替代；新增代码不要再写 `bg-xxx/90`。

---

## 9. 回滚（三步，任意一步都可独立成立）

1. **只回到旧界面**：把 `localStorage['garden-app-version']` 删掉或设为 `v1`（cookie 同名项一并清），页面立刻回到 V1；V1 就是原 `layouts/default.vue` 的代码，不需要改文件。
2. **关掉 V2 代码路径**：`app/layouts/default.vue` 改回 `<AppShellV1><slot /></AppShellV1>`（或直接 `git checkout` 该文件 + 删除 `AppShellV2.vue`/`app/components/v2/`/`app-v2.css` 及其在 `nuxt.config.ts` 的 css 条目）。
3. **连皮肤一起回滚**：见 `docs/theme-aurora.md` §回滚（清 `garden-skin` / 从 `nuxt.config.ts` 的 css 数组移除 `skin-aurora.css`）。

`server/` 与 `prisma/` 本次零改动，回滚不涉及数据库。

---

## 10. 现状更正（第一批落地后，2026-11-23）

### 10.1 实际骨架

| 项 | 本轮交付（现行） | §1–§9 描述的旧计划（已否决） |
| --- | --- | --- |
| `app/layouts/default.vue` | `AppShellMinimal`（`data-shell="minimal"`）当 `isV2`，否则 `AppShellV1`（`data-shell="v1"`） | `AppShellV2`（`data-shell="v2"`） |
| 版本轴取值 | `data-app="v1" \| "v2"`，风格轴值 `classic \| v2-minimal` | 只有 `v1 \| v2` |
| 首帧来源 | SSR `useHead` 的 `htmlAttrs` 读**账号 cookie** `garden-ui-style=<userId>~<style>` | `nuxt.config.ts` 内联脚本按 localStorage 写 `data-app` |
| 切换入口 | Classic 顶栏 `AppVersionToggle`（`data-app-toggle`）；A 顶栏 / 窄屏账户面板里的 `AppStyleSelector`（`data-style-option`） | RailNav + 底栏 + `/admin` |
| 死代码 | `app/components/AppShellV2.vue`、`app/components/v2/V2BottomNav.vue` —— **已删除**（批次一结束时的清理，见 §11.1）；`V2OmniBar` 仍被在用的 A 骨架共用 | — |

### 10.2 本轮修掉的一个真 bug（2026-11-23）

`AppShellMinimal.vue` 在 `onMounted` 里把 `useState('shell-header-ready')` 置真，但骨架内**没有** `#shell-header-actions` 锚点
（旧 `AppShellV1.vue:455` 与死代码 `AppShellV2.vue:163` 才有）。详情页 `app/pages/notes/[...slug].vue:551` 的
`<Teleport v-if="headerActionsReady" to="#shell-header-actions">` 因此在 A 骨架下找不到目标：

1. 手机上「取消 / 保存 / 目录与属性 / 更多操作」整批消失（页内操作行是 `hidden sm:flex`，<640 只剩这一个入口）；
2. 卸载时抛 `TypeError: Cannot read properties of null (reading 'parentNode')`（Vue 对无锚点 Teleport 取 `el.parentNode`）。

修法：在 `app/components/AppShellMinimal.vue` 顶栏右侧组首部补同 `id` 锚点（`data-header-actions`，`sm:hidden flex … empty:hidden`）。
验收项 `24b A 窄屏详情页顶栏动作槽在位` 守住这条（`{"has":true,"buttons":2,"labels":["目录与属性","更多操作"],"visible":true}`）。

### 10.3 验收证据（prod 产物，`127.0.0.1:3225`）

| 项 | 结果 |
| --- | --- |
| `pnpm build` | 通过（Nuxt 4.5.1 / Nitro 2.13.4 / Vite 8.2 / Vue 3.5.40；1960 client + 214 SSR modules；23.1 MB） |
| `scripts/acceptance/v2-verify.mjs` | **34/34 PASS**（批次二扩到 41 项，见 §11.4）（含 `26 无 console error`、`15 草稿跨骨架保留`、`12 隐藏列表监听已解绑`、`20–23 窄屏 dialog 语义`、`24b 顶栏动作槽`） |
| `pnpm typecheck` | exit 2，仅 4 处**既有**错误：`app/composables/useFacets.ts(173,40)` TS2321 ×2、`server/api/vault/notes/[...slug].put.ts(23,31)` TS7016（js-yaml 无声明）、`…(124,17)` TS2345；本次未新增 |
| 对照图 | `docs/screenshots/v2-vs-classic-notes-dark.png`（Classic 与 A 同页同色，1440×900 缩至 55%） |

复跑：

```bash
pnpm build
PORT=3225 node --env-file=.env scripts/acceptance/preview-boot.mjs   # 必须带 --env-file：生产模式缺 AUTH_SECRET 会直接退出
GARDEN_BASE=http://127.0.0.1:3225 node scripts/acceptance/v2-verify.mjs
```

---

## 11. 批次一收官（方案 A 详情页 + 共享层 + 清理，2026-11-23）

### 11.1 清理

| 动作 | 证据 |
| --- | --- |
| 删零挂载 `app/components/AppShellV2.vue`、`app/components/v2/V2BottomNav.vue` | `grep -rn "AppShellV2\|V2BottomNav" app scripts` 只剩 docs 提及；`.app-shell-v2` / `.v2-header` / `[data-v2-bottom-nav]` 在 `app/` 零引用 |
| 删调试残留 `.tmp-*`（43 个日志/探针/png） | 保留 `.tmp-fortran-draft.md`、`.tmp-jsmem.md`、`.tmp-psnote.md` 及 `.tmp/`、`.tmp-split/`、`.tmp-verify/`、`.tmp-vault-cpp-bak/`（非本任务产物） |
| `.tmp-preview-boot.mjs` → `scripts/acceptance/preview-boot.mjs` | 生产预览不再依赖根目录临时脚本 |
| 释放 3225 | `powershell -NoProfile -Command "Stop-Process -Id <pid> -Force"`；MSYS 下 `taskkill //PID` 报 `ERROR: Invalid argument/option - '//PID'` |
| `app-v2.css` 只留**有宿主**的规则 | 删掉 `.app-shell-v2`、`.v2-header`、`.v2-page`、`.v2-drawer`、`.omni-pop-*`（OmniBar 自带）、`[data-v2-row].is-hit`、`[data-tap44]`，以及 `@media(min-width:1280px){ [data-toc-nav]{display:none} }`（会把 A 桌面端大纲抽屉整块藏掉） |
| 删 `AppShellMinimal` 的全局压窄 hack | `.minimal-page-frame [class*="max-w-"]{max-width:760px}` 连同 `--minimal-measure` 一起删 —— 它会把**任何**视图自己声明的 max-w 篡改掉（A 详情列被它压成 672） |

### 11.2 共享层（供 A/B/C 三壳复用，Classic 不动）

| 文件 | 职责 |
| --- | --- |
| `app/composables/useNoteEditor.ts` | 编辑态机：`editing/draft/isDirty/saveStatus('idle'|'saving'|'queued'|'saved'|'timeout'|'conflict')/savedAt/conflictOpen/draftRestored`；动作 `startEdit/cancelEdit/saveNote/conflictOverwrite/conflictDiscard/conflictCancel/restoreDraft/resumeDraftIfAny/discardRestored/flushDraft/resetForSlug`；内含 800ms 草稿防抖、beforeunload、`registerVersionFlusher`、`SAVE_TIMEOUT_MS=15_000`、409 `NOTE_CONFLICT` 三选一、`settleQueued` 1.2s 一次性补取 |
| `app/composables/useNoteOutline.ts` | 大纲：从 `note.htmlContent` 抽 h2/h3、IntersectionObserver scroll-spy（`rootMargin:-8% 0px -78% 0px`）、阅读进度；活动项只改 `ul.scrollTop`（不用 `scrollIntoView`，避免整页跳） |
| `app/components/note/NoteSurface.vue` | 正文渲染/编辑同轴：`defineModel('draft')` + `ArticleReader` / textarea，`chrome='plain'|'card'`（B 用 card 圆角），`breadcrumb` 开关；自身不持状态、不碰路由 |
| `app/components/v2/V2NoteDetail.vue` | 方案 A 详情壳：单列 `--v2-read-measure:720px` + sticky 文档条（路径 + 目录/编辑/⋯）+ 按需抽屉；`data-v2-detail` / `data-v2-measure` / `data-v2-outline` / `data-v2-edit` / `data-v2-save` 是验收锚点 |

Classic 分支仍是 `[...slug].vue` 里原来的双右栏结构，只把面包屑改用 `ArticleReader` 的 `breadcrumb` 属性（默认 `true`，Classic 传默认值，字节零变化）。

### 11.3 方案 A 详情页与窄屏

- 桌面：`w=720`（验收区间 680–780）、在 `[data-scroll-root]` 内居中（`left=538 right=1258`）；无右侧常驻 `[data-toc-nav]`；大纲与属性走 `Sheet`（`TocRail variant="sheet"`，26 个条目）。
- 窄屏（390）：单列满宽 `w=399 measure=358`、无横向溢出；动作条在列内（「目录与属性 / 编辑 / 更多操作」），`#shell-header-actions` 锚点保留给 Classic 的 Teleport。
- 顶栏槽不再被 A 使用：详情页模板把 Teleport 包进 `<ClientOnly v-if="!isV2">`，A 的动作全在文档条里，手机上不会再出现「顶栏 + 列内」两份按钮。

### 11.4 验收（prod 产物，`127.0.0.1:3225`）

| 项 | 结果 |
| --- | --- |
| `pnpm build` | exit 0（23.1 MB / 5.55 MB gzip） |
| `scripts/acceptance/v2-verify.mjs` | **41/41 PASS**（新增 24c/24d/24e 窄屏详情、27/28/29 桌面详情结构、30 并排图） |
| 关键断言 | `27 w=720 left=538 right=1258 centered=true`、`28 railToc=0 bar=true edit=true headerDup=0`、`29 railToc=1 railVisible=true grid=740px 236px`、`24b {buttons:3,labels:["目录与属性","编辑","更多操作"]}`、`24e {present:true,visible:true,items:26}` |
| `pnpm typecheck` | exit 2，仍是 §10.3 那 4 处既有错误，本轮新增文件零错误 |
| 并排对照 | `.workbuddy/backups/v2-shots/note-classic-vs-minimal-dawn-dark.png`（Classic 与 A 同篇同色 `dawn+dark`） |

验收脚本踩过的坑（写在这里免得下次重踩）：

1. **草稿污染**：上一段用例在 localStorage 留下的 `garden:draft:*` 会让详情页一进来就是编辑态，`data-v2-edit`/`data-v2-outline` 本就不渲染。脚本现在每次打开详情前先 `clearDrafts(page)`。
2. **居中口径**：A 的目录树常驻左侧，阅读列的居中基准是 `[data-scroll-root]` 的中心，不是视口中心（视口中心永远偏右）。
3. **目录项不是锚点**：`TocRail` 的条目是 `button`（点击走 JS 平滑滚动），验收要数 `[data-toc-nav] button`，不是 `a[href^="#"]`。

## 12. 批次二收官：方案 B / C 落地 + 四风格全量验收（2026-11-23）

四套风格现在都是**独立骨架 + 独立视图**，不是换色：结构、圆角、间距、动效令牌都由各骨架根节点自己定义，颜色仍只来自 `data-skin` 与 `.dark`。

### 12.1 注册表与分发

| 风格 | 值 | 骨架 | `data-shell` | 页面视图 |
| --- | --- | --- | --- | --- |
| Classic | `classic` | `AppShellV1.vue` | `v1` | `pages/notes/*` 里的 Classic 分支（零改动） |
| A · 极简 | `v2-minimal` | `AppShellMinimal.vue` | `minimal` | `v2/V2NoteDetail.vue` + `v2/NoteList.vue` |
| B · 沉浸 | `v2-editorial` | `AppShellEditorial.vue` | `editorial` | `editorial/EditorialNote.vue` + `editorial/EditorialList.vue` |
| C · 工作台 | `v2-workbench` | `AppShellWorkbench.vue` | `workbench` | `workbench/WorkbenchNote.vue`（列表在骨架中栏） |

- `app/composables/useAppVersion.ts`：`AppStyle` 四值 + `ShellName` 四值 + `APP_STYLE_META`（含 `shell` 字段）+ `shellOf()/isAppStyle()`；`isV2 = appStyle !== 'classic'`（A/B/C 共用“新版”语义，Classic 顶栏那一击切回上次新版的快捷行为因此不用改）；皮肤/明暗两轴完全不在此文件。
- `app/layouts/default.vue`：`AppShellEditorial → AppShellWorkbench → AppShellMinimal → AppShellV1` 四路 `v-if/else-if`，外层 `KeepAlive`；首帧仍是 `useHead` 的 `htmlAttrs`（`data-style` / `data-app`），所以 SSR 直接命中目标骨架，没有 Classic 闪切。
- `app/components/AppStyleSelector.vue`：四项 `data-style-option`（`LayoutTemplate / AlignLeft / BookOpen / Columns3`），radiogroup 语义 + 方向键移动；非 compact 时 2×2 网格，compact 时横排。

### 12.2 B（`v2-editorial`）结构差异

- 顶栏 54px、**无常驻搜索框**：左「目录抽屉键 + 分类 kicker + 当前篇名」，右「更新时间 · 搜索触发器 · 新建 · 皮肤 · 明暗 · 头像」。静止态 `border-bottom: 1px solid transparent`，`main[data-scroll-root]` 滚过 4px 才挂 `.is-scrolled`（`color-mix(--line 80%)` + `backdrop-filter: blur(10px)`）。
- 目录是**覆盖式抽屉**（`position: fixed` + `translateX(-102%)`），展开前后正文列宽不变（验收 32 用列宽相等证明）；`Esc`/遮罩/换篇都会关。
- 列表按 `今天 / 昨天 / 本周 / 本月 / 更早` 分段，18px 标题 + 两行摘要 + 元信息行，没有勾选框、没有检索框（检索只有顶栏 ⌘K 一处）。
- 详情「篇头 → 元信息 → 正文」一条阅读轴：`.ed-column` = `--ed-measure: 736px`，正文包在 `.ed-paper`（`--surface` + 1px 边 + 14px 圆角）里；`ArticleReader` 的重复头部用 `:header="false"` 关掉，成熟度徽标并入篇头元信息。
- 令牌：`--ed-radius: 14px / --ed-radius-sm: 10px / --ed-measure: 736px / --ed-motion: 200ms`。

### 12.3 C（`v2-workbench`）结构差异

- 全宽 46px 紧凑工具栏：左「面包屑 + 紧凑检索」，右「新建 · 密度 · 皮肤 · 明暗 · 头像」。
- 三栏：`[data-wb-tree]` 248px（窄屏转抽屉）+ `[data-wb-mid]` 316px（高密度列表，行高 34px / cozy 52px，选中行左侧 2px `--accent` 指示条）+ 右栏 `<slot/>`（详情/预览/编辑）。
- **列表由骨架持有**（`useNoteList({ pageSize: 60 })`），换篇不重挂，所以 `j`/`k`/`↑`/`↓` 能连续阅览；移动即 `navigateTo`，中栏只做 `scrollTop` 跟随。
- 窄屏（`<1024px`）降级两级导航：中栏独占整屏 → 点行进详情（`[data-wb-back]` 返回列表），三栏绝不硬塞。
- 令牌：`--wb-grid: 4px / --wb-radius: 6px / --wb-motion: 160ms / --wb-tree-w: 248px / --wb-mid-w: 316px / --wb-row-h: 34px`。

### 12.4 共享层复用情况

`useNoteEditor`（编辑/保存/草稿/409）、`NoteSurface`（正文 + 编辑框 + 草稿条 + 保存态）、`useNoteOutline`（大纲 + scroll-spy）三件套被 A/B/C 同时消费：

- B：`NoteSurface chrome="card" :breadcrumb="false" :header="false"`，大纲留在篇内折叠块；
- C：`NoteSurface chrome="plain" :breadcrumb="false"`，大纲走 `@outline` 打开抽屉（与 A 同一个 `tocOpen`）；
- 仅新增两个可选属性，默认值保持 A/Classic 行为不变：`ArticleReader.header`、`NoteSurface.header`。

### 12.5 验收（`.output` 生产产物）

| 项 | 结果 |
| --- | --- |
| `pnpm build` | exit 0（23.3 MB / 5.57 MB gzip） |
| `scripts/acceptance/v2-verify.mjs` | **75/75 PASS** |
| 生产（`https://liutianle.cn`，v2.4.0 / 容器 `73c78d25cf32`） | **75/75 PASS**（首轮 70/75，5 项全落在 Classic 编辑/草稿时序，见 §12.6 第 6 条；加固等待后复跑全绿） |
| 16 组合 | `41` 段逐条断言 4 风格 × `dawn/aurora` × `light/dark` = **16/16**，皮肤轴断言改为读 head 内联引导脚本 + 客户端 `dataset.skin`/`.dark` |
| 热切换 | `42` workbench → editorial → minimal → classic → `[data-app-toggle]`，shells `editorial,minimal,v1,minimal`，四步草稿全保住（`drafts=4/4`） |
| 滚动保持 | `43` `scrolledTo=843 / restored=900`（重试到 scrollTop≥800 再切，避免内容增长把一次性赋值夹断） |
| B | `31` 列宽 736、篇头/元信息/大纲/编辑齐备、正文无「未记录」；`32` 抽屉前后列宽相等 + fixed；`33` 静止透明 → 滚动 `is-scrolled`；`34` 五类分段 + 20 行 + 无勾选框/无检索框；`39` 390px 无溢出 |
| C | `35` 三栏 248/316/876 + 60 行 + 桌面无返回键；`36` 指示条 `{w:2,h:25}`；`37` 键盘连续阅览；`38` 单击即预览；`40` 390px 两级导航（`midW=390`、返回后 URL `/notes`） |
| 零回归 | `1/2` 首屏 SSR、`5–11` Classic↔A 连续性、`12/13` 隐藏列表解绑键盘、`24b–24e` A 详情动作条、`27–29` A 单一列 / Classic 双栏 |
| 无错误 | `25/26` 无未捕获 JS、无 console error |
| `pnpm typecheck` | exit 2，仍是 §10.3 那 4 处既有错误（`useFacets.ts(173,40)`、`vault/notes.…put.ts(23,31)`、`…(124,17)`），本轮新增文件零错误 |
| 截图 | `docs/screenshots/all4-notes-dawn-dark.png`、`docs/screenshots/all4-note-dawn-dark.png`、`v2-editorial-dawn-dark-mobile{,-drawer}.png`、`v2-workbench-dawn-dark-mobile{-note}.png` |

复跑（prod 产物，Windows）：

```bash
pnpm build
PORT=3225 node --env-file=.env scripts/acceptance/preview-boot.mjs    # 不带 --env-file 会因缺 AUTH_SECRET 退出
GARDEN_BASE=http://127.0.0.1:3225 node scripts/acceptance/v2-verify.mjs
```

生产复跑（真实 RTT + 2106 篇库；脚本只发 GET 与本地草稿写入，不改库内容）：

```bash
GARDEN_BASE=https://liutianle.cn node scripts/acceptance/v2-verify.mjs
```

### 12.6 批次二踩坑

1. **`note.tags` 是关系对象**：接口返回 `[{ tag: { name } }]`，直接 `# {{ t }}` 会把整个对象渲染成 JSON。统一走 `app/utils/noteTags.ts` 的 `noteTagNames()` 归一。
2. **双标题**：B 的篇头自己画了「kicker → h1 → 元信息」，`ArticleReader` 又画一遍。加 `header` 开关而不是复制一套正文渲染——渲染、编辑、草稿必须只有一处实现。
3. **对比图里混进浮层**：截图前要按 `button[aria-label="账户菜单"]` 的 `aria-expanded` 判定并关掉账户下拉（`[data-style-option]` 在 `md:hidden` 里仍能被 querySelector 命中，数它不可靠）。
4. **SSR/客户端首帧不一致**：`useState` 里存「当前篇更新时间」这类只有客户端才知道的值，不能在 setup 里 immediate 写，否则顶栏 hydration mismatch；改为 `onMounted` + `watch` + `onBeforeUnmount` 清空。
5. **窄屏按钮折行**：C 详情条 `编辑` 在 390px 被挤成两行，`.wb-note-btn` 补 `flex: 0 0 auto; white-space: nowrap`。
6. **验收脚本对真实 RTT 过敏**（生产首轮 70/75 的唯一原因，不是产品缺陷）：固定 `sleep(400)` 之后立刻数 `getEventListeners(window).keydown`，会在 A 列表还没挂监听时读到 0（`A=0 → Classic=0`）；同理详情页固定等 500ms 后找「编辑」按钮，大库 + 真实网络下首帧还没 render（`进入编辑态=false`，连带 15/17/18 与 C 的 `42` 编辑态全挂）。加固办法：先 `waitForFunction` 等行/正文出现，再「点击 → 轮询」最多 8~10 轮；`[data-wb-edit]` 一段同样改成轮询。加固后生产 **75/75**，本地同版本仍 75/75。
