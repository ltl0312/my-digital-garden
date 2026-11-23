# 拾光 · 版本重构方案（V1 旧版 / V2 新版）

> 状态：**待对齐**（第 4 步）。本文只描述方案与证据，实施在确认后开始。
> 关系说明：本文的「版本」轴（V1 ↔ V2，交互与信息架构）与 `docs/theme-aurora.md` 的「皮肤」轴（经典 dawn ↔ 流光 aurora）**互相正交**，任意组合共 4 态。

---

## 0. 两条轴的定义（不可混淆）

| 轴 | 载体 | 持久化 | 控制什么 | 实现层 |
| --- | --- | --- | --- | --- |
| 版本 | `html[data-app="v1"\|"v2"]` | `localStorage['garden-app-version']` | 布局骨架、信息架构、交互流程、页面内部结构 | Vue 组件层（不同模板 / 不同行为） |
| 皮肤 | `html[data-skin="dawn"\|"aurora"]` | `localStorage['garden-skin']`（已存在） | 颜色、圆角、阴影、玻璃、动效曲线 | CSS 令牌层（已交付） |
| 明暗 | `html.dark` | `localStorage['theme']`（已存在） | 令牌的另一组取值 | CSS 令牌层（已存在） |

**为什么版本必须落在组件层**：V2 不是"换一套令牌"，而是换掉 DOM 结构（三段式骨架取代 rail+顶栏+侧栏）、换掉交互（即时搜索取代提交式搜索、无限滚动取代分页、双栏阅读取代单栏）、换掉状态归属（列表状态从页面局部提升为可复用缓存）。这些都无法靠追加 CSS 达成。因此 V2 的规则写在 `app/assets/css/app-v2.css` 里**只做"新结构专属的排版与动效"**，主视觉仍复用 `main.css` + `skin-aurora.css` 的令牌——主题资产全量继承，V2 在 dawn 与 aurora 下都成立。

**为什么 V1 零回归是结构性的**：V1 保持现有 `app/layouts/default.vue` 的 DOM 与全部页面组件不动，切换只是把渲染分支指向另一棵组件树，不存在"改回去"。

---

## 1. 现状盘点（信息架构 + 操作路径 + 组件分工）

### 1.1 信息架构

```
/            首页仪表盘：统计条 + 分类卡 + 最近笔记（useAsyncData 'notes-recent'）
/notes       笔记列表：搜索 + 排序 + 密度 + 筛选芯片 + 20/页分页
/notes/<slug> 笔记详情：正文 + 目录（≥1280 常驻，<1280 抽屉）+ 编辑态 + 草稿
/browse      分类浏览：按 kind/value 列举（?kind=type&value=MOC）
/admin       管理后台：密钥、导入、备份、审计、AI 建议（1136 行单页）
/login       登录
```

### 1.2 关键操作路径（现状）

| 路径 | 步骤数 | 现状事实（代码证据） |
| --- | --- | --- |
| 找一篇笔记（知道名字） | 3~4 步 + 1 次回车 | `app/pages/notes/index.vue:28,125`：搜索框是局部 `searchInput`，只在 `@keyup.enter` 提交；边打不搜 |
| 找一篇笔记（模糊） | 先猜分类或在 `/browse` 里翻 | 无全局检索入口；`CommandPalette` 只在 `⌘K`（桌面）里，移动端无入口 |
| 读完一篇，看下一篇 | 返回列表 → 重新滚动定位 → 点开 | `app/pages/notes/[...slug].vue:96-105` 换篇 `resetForSlug()` 把 `note=null`，正文区整块空白；返回列表滚动位置丢失（见 §4 实测 `480 → 0`） |
| 批量整理（改成熟度/移动多篇） | 逐篇打开 → 编辑 → 保存 | 列表无多选，`NoteRow` 是纯链接；批量操作零支持 |
| 移动端导航 | 侧栏抽屉 + 底部 TabBar 二选一 | `app/layouts/default.vue` 抽屉遮罩 + `BottomTabBar.vue`；TabBar 只在 `!editorOpen` 时出现 |

### 1.3 组件分工（现状）

- 骨架：`app/layouts/default.vue`（635 行）承担 rail + 顶栏 + 侧栏 + 抽屉 + 全局浮层 + 快捷键，是一个"上帝布局"。
- 列表：`app/composables/useNoteList.ts`（166 行，route.query 驱动，`watch(()=>route.query)` 全量 reload）+ `NoteRow` + `Pagination`。
- 详情：`app/pages/notes/[...slug].vue`（758 行）自带数据加载、草稿、编辑态、导出、目录抽屉。
- 侧栏树：`ContextSidebar.vue`(566) + `FileTree.vue`(303)，挂载在**布局里**，即所有页面都带这棵树。

---

## 2. 卡顿与摩擦定位（可证 + 可复现）

性能数字来自 `scripts/acceptance/perf-probe.mjs` 在本机 **prod 产物 + 4× CPU 节流**下的实测（原始 JSON：`.workbuddy/backups/perf/v1-baseline-*.json`）。

| # | 摩擦点 | 症状 | 根因（代码位置） | 实测/可复现证据 |
| --- | --- | --- | --- | --- |
| F1 | 列表 → 详情 | 点开一篇要等 1.3s，期间旧列表已消失、正文区空白 | 详情页 `await loadNote()` 走 `useRequestFetch` 的水合请求，页面切换无骨架、无预取 | `list→detail 1325ms` |
| F2 | 返回列表丢滚动 | 从详情返回，列表回到顶部，得重新找刚才那行 | `<main>` 是自绘滚动容器（`overflow-y-auto`），浏览器 `history.scrollRestoration` 对它无效，且列表数据随页面卸载重建 | `scrollTop 480 → 0` |
| F3 | 搜索是"提交式" | 输错一个字要手动重打回车；每次回车 `router.push` 进历史，后退键被搜索污染 | `notes/index.vue:28,125`；`:47-53` 用 `router.push` | 代码即证据 |
| F4 | 换篇必经"空白闪" | 阅读长文时按上一篇/下一篇，正文整块消失再出现 | `[...slug].vue:96-105` `resetForSlug()` 清空 `note` | 代码即证据 |
| F5 | 长列表无键盘操作 | 鼠标必须精确点到行；列表页无法用键盘"下一篇/下一行" | 无 focus 管理、无 listbox 语义 | 代码即证据 |
| F6 | 批量操作缺位 | 整理 10 篇要点开 10 次 | `NoteRow.vue:75` 是纯 `NuxtLink` | 代码即证据 |
| F7 | 每次 SSR 导航都带整库树 | 首屏 payload 偏大（2107 篇 slug+title） | `server/api/vault/tree.get.ts` 10s 缓存整树，随布局 SSR | `DOM 944 nodes`、`JS 486KB`（含树数据） |
| F8 | 移动端无全局搜索 | 手机上只能进 `/notes` 再点搜索框 | `CommandPalette` 无移动端入口 | 代码即证据 |
| F9 | 密度/排序控件占位 | 列表页顶部两排控件挤压首屏可见行数 | `notes/index.vue` 排序 + 密度两组分段控件常驻 | 目视 + 49 项断点验收截图 |
| F10 | 侧栏拖拽滞后 | 拖动宽度时内容跟不上手指 | 已在主题任务中修（`resizing` 时 `transition:none`），V2 直接继承 | 已修复 |

**不属于本次范围**（明确不动）：`/admin` 五个大面板的内部交互（ImportDialog/BackupPanel/AuditPanel/SuggestionReviewDialog）、接口契约、鉴权、vault 写入逻辑。

---

## 3. 新版（V2）方案

### 3.1 信息架构（V2）

```
V2 骨架 = 左侧图标栏（保留品牌与主导航，宽 60） + 命令栏 OmniBar（顶栏内嵌即时搜索）
        + 主内容区（列表/阅读两态可切换，宽度随内容自适应）
        + 右侧检视器 Inspector（目录 / 属性 / 回链，可折叠，≥1280 常驻）
        + 移动端：底部 4 键导航（首页 / 笔记 / 搜索 / 我的）+ 上滑手势面板
```

- 检索升为一等公民：**OmniBar 即时过滤**（客户端索引，零请求），`/` 聚焦，`⌘K` 命令面板，移动端底栏「搜索」直接开面板。
- 列表与阅读不再互相摧毁：V2 的 `/notes` 是**可切换的主区**（列表 ↔ 阅读），返回时列表实例与滚动位置原样还在。
- 检视器取代"目录抽屉"，`<1280` 折叠为底部 sheet（复用现有 `Sheet.vue`）。

### 3.2 关键交互流程

**R1 找笔记**：`/` 或点 OmniBar → 输入 2 字 → 即时列出命中（标题/路径/标签，客户端索引，命中片段高亮）→ `↑/↓` 选 → `Enter` 打开；`Esc` 关闭并回到原位置。零网络请求，字符间延迟目标 < 16ms。

**R2 阅读与换篇**：点开 → 内容区**保留上一屏**并显示顶部 2px 进度条 + 骨架行，数据到达后交叉淡入（View Transitions，可关）；`j/k` 或检视器底部「下一篇」换篇，**不清空旧内容**；预取相邻两篇（`prefetch` on hover/进入视口）。

**R3 返回不丢位**：V2 自管滚动记忆——`useState` 存 `scrollTop` + query key，返回时 `nextTick` 内恢复；浏览器后退同样生效。

**R4 批量整理**：行内 checkbox（hover/长按显现）→ 选中 2+ 行出现底部浮动操作条（改成熟度 / 移动到… / 加标签）→ 操作走既有 API（`/api/vault/...`），无新增接口。

**R5 版本切换（单按钮）**：顶栏右侧一个「V1/V2」切换按钮（三分段：旧版 / 新版 + 主题胶囊紧邻）。点击 → 先 `draftStore.flush()` → 切 `data-app` → 新骨架挂载 → `restoreDraft()` → 恢复 `scrollTop` 与 `route.fullPath` 不变。**不做 `location.reload`、不做 `:key` 重挂 `<NuxtPage>`**，因此路由、滚动、未保存草稿、历史长度全部连续。

**R6 主题切换（新增入口）**：保留既有三处（RailNav 星星按钮、顶栏皮肤胶囊、移动端用户菜单项），V2 **新增第四处**：`/admin` 的「外观」卡片（版本 + 皮肤 + 明暗三合一），并在 V2 顶栏把主题胶囊与版本切换并排，形成"外观区"。

### 3.3 功能增删表

| 功能 | 增/删/改 | 理由（如何更顺手/更流畅） | 影响面 |
| --- | --- | --- | --- |
| OmniBar 即时过滤搜索 | 增 | 提交式搜索要 1 次回车 + 1 次往返；即时过滤把"找笔记"从 3 步降到 1 步，且零请求 | 新增 composable + 组件；不改接口（索引来自已有 `/api/vault/tree`） |
| 客户端检索索引 | 增 | 2107 篇的 slug+title 约 90KB，一次加载、常驻内存，命中 < 1ms | 内存 +~90KB；首屏不变（延后到 idle 加载） |
| 键盘导航（`j/k/Enter/x`） | 增 | 长列表用键盘比鼠标快 3~5 倍；`x` 多选零鼠标 | 列表页 + 行组件 |
| 列表多选与批量操作 | 增 | 整理 10 篇从 30+ 步降到 4 步 | 行组件 + 浮动操作条；复用既有写入 API |
| 滚动位置记忆 | 增 | 修 F2（实测 480→0） | 新增 `useScrollMemory` |
| 换篇不清空（保留上一屏） | 改 | 修 F4，消除整块空白闪 | 详情页 |
| 相邻笔记预取 | 增 | 修 F1 主因；目标把 1325ms 压到 ≤400ms | 详情页 + Nuxt prefetch |
| 无限滚动取代分页 | 改 | 少一次"点页码 → 等 SSR → 顶部重排"；保留 URL `?page=` 兼容深链 | 列表页；`Pagination` 组件在 V2 中隐藏（V1 保留） |
| 密度控件 | 删（V2） | 常驻控件挤压首屏；改为随视口与"阅读/浏览"意图自动，命令面板可手动覆盖 | 列表页顶部瘦身 1 行 |
| 排序控件 | 改 | 折进 OmniBar 右侧下拉，选中即生效（不再占一整行） | 列表页 |
| 右侧检视器 | 增 | 目录/回链/属性常驻，减少"打开抽屉→看完→关闭"两次点击 | 详情页；复用 `TocRail` |
| 移动端底部 4 键 + 上滑面板 | 改 | 现有 TabBar 是 5 键且含"更多"；改 4 键 + 手势面板把搜索提到一级 | `BottomTabBar.vue`（V2 分支） |
| 手势：右滑返回、长按多选 | 增 | 移动端覆盖浏览器后退按钮以外的路径 | `useLongPress` 已有基础 |
| `/browse` 独立页 | 保留 | 深链与分享仍需要 | 不变 |
| `/admin` 内部交互 | 不改 | 与目标无关，风险高 | 无 |
| 埋点 | 不做 | 需后端 + 表；本任务只做本地性能测量 | 无 |

**净增删**：增 8、改 4、删 1（密度控件，仅 V2）、不改 1 区（`/admin` 面板）。

### 3.4 两版共存与切换机制

- `app/composables/useAppVersion.ts`：`useState('app-version')` + `localStorage['garden-app-version']` 白名单（仅 `v1`/`v2`，脏值回落 `v1`）+ `storage` 事件跨标签同步 + `setAppVersion` 走与 `setSkin` 相同的过渡策略（`startViewTransition` 可用则用，`prefers-reduced-motion` 时退回 class 过渡），切换前 `await draftStore.flush()`，切换后 `restoreDraft()` 与原 `scrollTop`。
- `app/layouts/default.vue`：变成分发器——`<AppShellV1>`（现有 635 行原样抽成组件，DOM 与类名逐字保留）或 `<AppShellV2>`（新骨架）。**唯一共享**：`useAuth`、`useToast`、`useConfirm`、`CommandPalette` 宿主位、`ClientOnly` 浮层。
- FOUC 内联脚本（`nuxt.config.ts:25`）追加 `data-app` 写入，与 `data-skin`/`.dark` 同段同源，首帧即正确版本，无闪切。
- 主题入口：既有三处不动；V2 顶栏新增版本切换按钮，主题胶囊与其相邻；`/admin` 新增「外观」卡片作为第四处主题入口（V1 也可访问，纯增量）。

### 3.5 移动端方案

| 项 | 取值 |
| --- | --- |
| 断点 | 沿用现有 `useViewport.ts`：手机 `<640`、平板 `640~1023`、桌面 `≥1024`；检视器常驻门槛 `≥1280`（与现行 TocRail 一致） |
| 触控目标 | 一级操作 ≥44×44（现状断点验收要求 ≥38，V2 提到 44）；行内 checkbox 视觉 18，热区 44 |
| 导航形式 | 底部 4 键固定（首页/笔记/搜索/我的）+ 上滑面板（最近、分类、外观）；进入阅读态时底栏自动隐藏（沿用 `editorOpen` 语义，改为 `readingFocus`） |
| 手势 | 右滑（<64px 起手，>96px 触发）返回上级；列表长按 400ms 进入多选；下拉刷新列表 |
| 安全区 | 沿用 `viewport-fit=cover` + `env(safe-area-inset-bottom)`（现有 TabBar 已有） |

### 3.6 既有缺陷处理（本次一并处理）

| 缺陷 | 处理方式 | 对 V1 的影响 |
| --- | --- | --- |
| `bg-surface/90` 透明度失效（Tailwind 3.4 + `var()` 字符串颜色） | 新增 `--surface-glass`/`--line-glass` 真 rgba 令牌（`main.css` 追加，不改 `colors.surface` 形式），顶栏与 TabBar 改用 `bg-[var(--surface-glass)]`；V1 同步生效 | V1 顶栏从"不透明面 + 无效模糊"变为真半透明 —— **属于外观变化，需你确认**（可只在 V2 生效） |
| `rounded` 默认 4px 68 处 | 把 `--r-6` 暴露为 Tailwind `rounded-ds1`，逐处替换为语义档位；只改 `app/` 内组件 | V1 圆角统一，视觉微变 |
| `StatusBadge` GROWING 4.30:1 | 徽章前景色按 `--hue-l` 降 4 个点或改 `--surface-2` 底 | 极轻微 |
| `admin.vue` 三处 `bg-white` 旋钮 | 改 `bg-[var(--surface)] ring-1 ring-[var(--line-strong)]` | 浅 accent 皮肤下旋钮不再消失 |

### 3.7 性能对比表（基线为实测，目标为验收门槛）

测量方法：`pnpm build` → `node --env-file=.env scripts/start-prod.mjs`（本机 3000）→ `scripts/acceptance/perf-probe.mjs <label>`，Chrome 无头 + **4× CPU 节流**、冷缓存、同一份 2107 篇数据、取 3 次中位数。

| 指标 | V1 实测 | V2 目标 | 测法 |
| --- | --- | --- | --- |
| 冷启动 TTFB | 32ms | ≤ 50ms | Navigation Timing |
| 冷启动 FCP | 328ms | ≤ 360ms | Paint Timing |
| 冷启动 load | 410ms | ≤ 460ms | Navigation Timing |
| JS 传输量 | 486KB | ≤ 526KB（+≤40KB） | resource entries 汇总 |
| CSS 传输量 | 82KB | ≤ 102KB | 同上 |
| 列表 → 详情 | 1325ms | **≤ 400ms** | mark→h1 可见 |
| 详情 → 列表 | 745ms | ≤ 500ms | mark→首行可见 |
| 返回后 scrollTop | 480 → **0** | **480 → 480** | 见 F2 |
| 列表滚动 fps | 221 | ≥ 200（不劣化） | rAF 采样 60 帧 |
| 输入延迟 avg/p95 | 5.81 / 6.7ms | ≤ 6 / ≤ 8ms | 8 次 keydown→下一帧 |
| 即时搜索命中延迟 | 无（需回车） | 键到列表更新 ≤ 1 帧 | 新增指标 |

> 说明：fps 221 是"远快于 60"的未封顶读数（无头 + 合成层），只用于相对比较，不作为绝对值宣传。

---

## 4. 风险与回滚

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 两套骨架导致维护双份 | 后续改动要改两处 | V1 冻结为"归档组件"（`AppShellV1.vue` 不加新功能）；共享层收敛到 composables |
| V2 组件树更重，首屏反而变慢 | 违背目标 | 预算硬门槛（JS +≤40KB / FCP ≤360ms）；检索索引 idle 加载；检视器按需挂载 |
| View Transition 在自绘滚动容器上抖动 | 视觉瑕疵 | 提供"关闭过渡"开关（`prefers-reduced-motion` 自动关），实测不达标即退回 class 过渡 |
| 无限滚动破坏深链 | 分享链接打不开指定页 | 保留 `?page=` 解析；进入时按页补齐 |
| 批量操作误伤 | 数据风险 | 全部走既有 API + 二次确认（`useConfirm`）+ 操作后可撤销 toast |
| 切换时草稿丢失 | 数据丢失 | 切换前 `await flush()`；acceptance 用真实脏草稿验证 |

**回滚（3 步）**：
1. `localStorage.removeItem('garden-app-version')` → 下次加载回落 V1；或点顶栏「旧版」按钮即时回退。
2. 需要彻底移除：删除 `app/components/AppShellV2.vue`、`app/components/v2/*`、`app/composables/useAppVersion.ts`、`app/assets/css/app-v2.css`，并把 `layouts/default.vue` 的分发器改回直接渲染 V1 分支（该分支是现状代码的逐字搬迁）。
3. `git revert <本次提交>` 即可整体回到主题任务结束时的状态（V1 与皮肤资产不受影响）。

---

## 5. 待对齐（5 项，需你确认后实施）

1. **未保存的编辑内容**：切换版本时按"先 flush 草稿 → 切 → 自动恢复"处理（默认）；是否也需要保留"编辑态本身"（即切完仍在编辑框里、光标位置也恢复）？
2. **改动面边界**：本方案 **0 表 / 0 接口 / 0 迁移**（检索索引复用 `/api/vault/tree`，批量操作复用现有写入 API）。是否接受？
3. **既有缺陷的 V1 影响**：`bg-surface/90` 与 `rounded` 两项修好后 V1 外观会有可见微变。是"两版都修"（推荐，一次到位）还是"只修 V2、V1 保持原样"？
4. **功能删减**：仅删 V2 的密度控件（改成自动 + 命令面板覆盖），V1 全留。是否接受？
5. **主题第四入口**：放在 `/admin` 的「外观」卡片（推荐，最符合你给的选项），还是也放到 V2 顶栏与版本切换并排？
