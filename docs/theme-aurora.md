# 主题「流光 / AURORA」设计与实现说明

> 一句话：在**完全不动旧主题**的前提下，新增一套可一键切换的第二皮肤（亮 + 暗），
> 旧主题的像素、动效、交互肌肉记忆全部保持原样，切换过程中路由、滚动、侧栏宽度、编辑态都不丢。

- 旧皮肤：`data-skin="dawn"`（默认，**零 CSS 命中**，等同改造前的 DAWN）
- 新皮肤：`data-skin="aurora"`（本文档描述的「流光」）
- 皮肤与明暗是**两条正交的轴**：`theme`（light/dark）× `skin`（dawn/aurora），组合出 4 种形态

---

## 1. 交付清单

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 新增 | `app/assets/css/skin-aurora.css` | 新主题全部样式（375 行），所有规则挂在 `html[data-skin="aurora"]` 之下 |
| 新增 | `app/composables/useSkin.ts` | 皮肤状态单源 + 持久化 + 跨标签同步 + 过渡编排 |
| 新增 | `app/components/SkinToggle.vue` | 顶栏分段胶囊（经典 / 流光） |
| 新增 | `scripts/acceptance/skin-verify.mjs` | 28 项自动验收（首帧、令牌、连续性、脏值、减少动效、四态截图） |
| 改动 | `app/layouts/default.vue` | `app-shell` / `app-header` / 环境光层 / 顶栏分段控件 / 移动端菜单项 / 拖拽去过渡 |
| 改动 | `app/components/RailNav.vue` | 图标栏新增皮肤按钮（Sparkles），补 aria |
| 改动 | `app/composables/useTheme.ts` | 修「非单例 isDark」与「localStorage 无保护」两个真实缺陷 |
| 改动 | `nuxt.config.ts` | 接线 `skin-aurora.css`；首帧脚本同时写 `.dark` 与 `data-skin` |
| 改动 | `app/assets/css/main.css` | `theme-switching` 强制过渡收进 `prefers-reduced-motion: no-preference` |
| 改动 | `app/components/ConfirmHost.vue`、`app/components/ImportDialog.vue` | 修主按钮文字色冲突（暗色下白字仅 1.82:1） |

**回归禁区**：`server/` 与 `prisma/` 零改动（0 表 / 0 接口 / 0 迁移），`git status` 可证。

---

## 2. 设计目标与取舍

| 目标 | 做法 | 取舍说明 |
| --- | --- | --- |
| 更丝滑 | 只对 `transform / opacity / color / background-color / box-shadow / border-color` 做过渡；按压 3% 内缩；卡片悬停 2px 抬升；缓出曲线换成 `cubic-bezier(.22,1,.36,1)`（尾部更慢、收得更干净） | 不用 `transition-all`，避免触发布局属性重排 |
| 更高级 | 冷雾瓷白面 + 靛蓝主色；圆角整体放大一档；阴影改「近距硬影 + 远距柔影」双层；顶栏/图标栏真毛玻璃；极低强度环境光 | 环境光只做氛围，不承载信息；强度压到只在边角可见 |
| 更自然 | 玻璃体、光晕式聚焦、2px+4px 双环键盘焦点、按压/悬停反馈 | 全部沿用原语义令牌名，68 个组件不改模板即换肤 |
| 不破坏旧主题 | 新主题规则**全部**带 `html[data-skin="aurora"]` 前缀，`data-skin="dawn"` 时一条都不命中 | 旧主题不是「改回去」，而是从来没被改过 |

被否决的方案：把明暗开关升级成「外观面板」并让桌面端切明暗从 1 击变 2 击（会破坏旧主题的肌肉记忆），
以及新增后端偏好表做跨设备同步（皮肤是表现层状态，塞进鉴权身份属过度设计）。

---

## 3. 视觉规范

### 3.1 颜色令牌（亮色 · 冷雾瓷白）

| 令牌 | AURORA | DAWN（对照） | 用途 |
| --- | --- | --- | --- |
| `--canvas` | `#F1F4FA` | `#F5F4EF` | 页面底 |
| `--surface` | `#FFFFFF` | `#FFFFFF` | 卡片/面板 |
| `--surface-2` | `#F7F9FE` | `#FAF9F5` | 次级面 |
| `--surface-3` | `#E9EEF9` | `#F1EFE8` | 悬停/分段底 |
| `--line` | `#E0E6F2` | `#E6E3D9` | 分隔线 |
| `--line-strong` | `#6F7C93` | `#8E8778` | 控件边界（对 `--surface-3` 3.9:1） |
| `--ink` | `#0B1220` | `#191C22` | 正文 |
| `--ink-2` | `#3C4860` | `#4C545F` | 次要文字 |
| `--ink-3` | `#55607A` | `#616A77` | 辅助文字（对 `--surface-3` 5.29:1，12px 达 AA） |
| `--accent` | `#4C5BD4` | `#0E7C5A` | 主色（白底 5.56:1） |
| `--accent-text` | `#3F49C0` | `#0C6E4F` | 主色文字（`--surface-3` 上 5.75:1） |
| `--accent-ink` | `#FFFFFF` | `#FFFFFF` | 压在 accent 上的字 |
| `--accent-2` | `#0FA3B1` | — | 青，仅渐变/装饰 |
| `--accent-3` | `#A855F7` | — | 紫，仅渐变/装饰 |
| `--accent-grad` | `linear-gradient(135deg,#4C5BD4, color-mix(in srgb, #4C5BD4 62%, #A855F7))` | — | 主按钮，最差一端白字 4.9:1 |
| `--hue-s / --hue-l` | `62% / 46%` | `58% / 44%` | 领域色族（`.hue-soft`）在冷底上的校准值 |

### 3.2 颜色令牌（暗色 · 夜航深空）

| 令牌 | AURORA 暗 | DAWN 暗（对照） |
| --- | --- | --- |
| `--canvas` | `#070A12` | `#0A0D13` |
| `--surface` | `#0E1421` | `#11151E` |
| `--surface-2` | `#121A2A` | `#151A24` |
| `--surface-3` | `#19233A` | `#1C222E` |
| `--line` | `#212C42` | `#222A37` |
| `--ink` | `#EEF2FA` | `#E9ECF2` |
| `--ink-3` | `#8794AC`（`--surface-3` 上 5.0:1） | `#828CA0` |
| `--accent` | `#8B9CFF` | `#3FD98B` |
| `--accent-text` | `#A8B6FF`（`--surface-3` 上 8.0:1） | `#3FD98B` |
| `--accent-ink` | `#070A12` | `#08110C` |

暗色自带黑系 `--shadow-1/2/3`，顺带补上了旧主题暗色「沿用亮色阴影导致卡片浮不起来」的观感缺失。

### 3.3 形状、动效、玻璃

| 维度 | AURORA | DAWN | 影响面 |
| --- | --- | --- | --- |
| 圆角 | `--r-6/8/12/16/20` = `8/10/14/18/24` | `6/8/12/16/20` | 只影响 Tailwind 已暴露的 5 档；`rounded`（4px 默认）68 处不受影响 |
| 阴影 | 双层（近距硬 + 远距柔） | 单层 | `shadow-ds1/2/3` |
| 时长 | `140/240/420ms` | `120/200/320ms` | `duration-micro/base/drawer` |
| 曲线 | `cubic-bezier(.22,1,.36,1)` | `cubic-bezier(.32,.72,0,1)` | `ease-dawn` |
| 阅读栏宽 | `--measure: 744px` | `720px` | 17px 正文约 43.8 字/行 |
| 玻璃 | `--glass: rgb(255 255 255 / .74)` + `blur(18px) saturate(1.6)` | 无（`bg-surface/90` 的透明度在 Tailwind 3.4 下失效，实际是不透明面） | 仅 `.app-header` / `.app-rail` |

环境光层 `.skin-ambient`：两段径向渐变（靛蓝 / 青），26s 呼吸 + 34s 漂移，
`z-index:-1` 且被 `.app-shell{isolation:isolate}` 关在 shell 层叠上下文里，不会跑到 `body` 后面；
`sizes` 由 `prefers-reduced-motion`、窄屏、`@supports not (backdrop-filter)` 三处降级。

---

## 4. 架构：三层 + 一条硬规则

```
① 词法层  app/assets/css/main.css      :root / .dark  →  DAWN 的全部令牌（未改语义，仅修 reduced-motion 冲突）
② 皮肤层  app/assets/css/skin-aurora.css  html[data-skin="aurora"] / html.dark[data-skin="aurora"]  →  覆盖令牌 + 追加流光专有规则
③ 状态层  app/composables/useSkin.ts   useState('skin-id')  →  唯一真源，负责 setAttribute / localStorage / 过渡编排
```

**硬规则：皮肤层里的每一条选择器都必须以 `html[data-skin="aurora"]` 开头。**
所以 `data-skin="dawn"` 时这份 CSS 一条规则都不命中，旧主题的显示效果不是「调回去的」，而是**从未被触碰**。

### 4.1 特异性

| 目标 | 选择器 | 特异性 |
| --- | --- | --- |
| 亮色覆盖 `:root` | `html[data-skin="aurora"]` | 0,1,1 > 0,1,0 |
| 暗色覆盖 `.dark` | `html.dark[data-skin="aurora"]` | 0,2,1 > 0,1,0 |

顺序上 `skin-aurora.css` 排在 `main.css`、`katex.min.css` **之后**（`nuxt.config.ts` 的 `css` 数组末位），
保证同属性竞争时后出现者胜。

> 踩坑记录（真实踩到过）：文件头注释里写了 `--r-*/--shadow-*`，其中 `*/` 提前闭合了注释，
> 导致后续文本变成非法 CSS，把紧随其后的**整个亮色令牌块**吞掉——亮色不生效、暗色正常，
> 极易误判成选择器问题。注释里禁止出现 `*/` 序列。

### 4.2 首帧（FOUC）

`nuxt.config.ts` 的 `head.script` 内联脚本在 `body` 渲染前同步执行，两条轴同一个白名单：

```js
var d=document.documentElement,t=localStorage.getItem('theme')
if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches)) d.classList.add('dark')
var s=localStorage.getItem('garden-skin')
if(s==='aurora'||s==='dawn') d.setAttribute('data-skin',s)
```

判定逻辑与 `useTheme.ts` / `useSkin.ts` 同源同白名单，否则冷启动会先闪一帧旧皮肤。

---

## 5. 切换功能

### 5.1 三个入口（都不侵占旧主题的既有位置）

| 入口 | 位置 | 可见性 | 行为 |
| --- | --- | --- | --- |
| 图标栏按钮 | `RailNav` 底部（明暗按钮下方） | `lg` 以上 | 一键在经典 / 流光之间切换，`title`/`aria-label` 带当前皮肤名 |
| 顶栏分段胶囊 | 搜索框左侧 | `lg` 以上 | 显式两选一，`role="radiogroup"` + 两个 `role="radio"` |
| 用户菜单项 | 移动端头像菜单 | `< lg` | 「主题：经典（切换到流光）」 |

明暗开关**保持 1 击**，位置、图标、快捷键全部不变。

### 5.2 状态机

```
setSkin(next)
  ├─ next === current ? return
  ├─ reduce 或 无 startViewTransition → swapWithClassTransition()
  │     html.theme-switching（复用 main.css 的 0.2s 颜色过渡）→ 双 rAF → commit() → 260ms 兜底移除
  └─ 否则 → swapWithViewTransition()
        html.skin-vt（`* {transition:none!important}`）→ document.startViewTransition(commit)
        → finished/900ms 兜底移除 → ::view-transition 交叉淡入 420ms

commit()（幂等、无副作用面）
  skin.value = next
  documentElement.setAttribute('data-skin', next)
  localStorage.setItem('garden-skin', next)   // try/catch 包裹，禁写失败不影响切换
```

- **跨标签页**：监听 `storage` 事件同步 `garden-skin`
- **脏值**：`normalizeSkin()` 只认 `'dawn' | 'aurora'`，其余（`'AURORA'`、`'{"skin":"aurora"}'`、`''`、`'null'`、`'sql'`）一律静默回落 `dawn`，不清键、不报错
- **不做的事**：不 `location.reload()`、不 `:key` 重挂 `AppShell`、不动 `router`、不写服务端

### 5.3 连续性保证

切皮肤只改 `<html>` 的两个属性：

| 观测锚点 | 切换前 → 切换后 | 实测 |
| --- | --- | --- |
| `route.fullPath` | `/notes` → `/notes` | PASS |
| `main[data-scroll-root].scrollTop` | 420 → 420 | PASS |
| `--sidebar-w` | 不变 | PASS |
| `history.length` | 不变 | PASS |
| DOM 节点（哨兵属性 `data-skin-sentinel`、`window.__skinSwitchMarker`） | 仍在 | PASS（未重挂载） |
| `editorOpen` / 草稿 | 未触碰 | 结构上保证 |

---

## 6. 顺带修掉的既有缺陷

| # | 缺陷 | 证据 | 修法 |
| --- | --- | --- | --- |
| 1 | `useTheme` 的 `isDark` 是模块内 `ref`，每次调用新建一份 → 图标栏与用户菜单各持一份状态，可能不一致 | 原 `app/composables/useTheme.ts:4` | 改 `useState('theme-is-dark')` 单源 |
| 2 | `localStorage.setItem` 无保护，异常会让 `theme-switching` 永久驻留，反而压制 reduced-motion | 原 `useTheme.ts` 切换流程 | try/catch + 260ms 定时兜底移除 |
| 3 | `html.theme-switching *`（0,1,1 + `!important`）压过 `@media (prefers-reduced-motion: reduce)`（`*`，0,0,0）→ 减少动效用户仍被强制 0.2s 过渡 | `main.css:364-369` vs `189-196` | 整段包进 `@media (prefers-reduced-motion: no-preference)` |
| 4 | 侧栏宽度带 `transition-[width] duration-drawer`，拖拽时 CSS 过渡追不上 `pointermove`，手感滞后 | `default.vue:486` | 拖拽中 `style.transition='none'` |
| 5 | 主按钮同时挂 `text-white` 与 `text-[var(--accent-ink)]`，暗色下白字压在 `#3FD98B` 上仅 1.82:1 | `ConfirmHost.vue:32`、`ImportDialog.vue:444` | 去掉 `text-white`，统一走 `--accent-ink`（danger 分支保留 `text-white`） |

第 5 条在亮色下零变化（`--accent-ink` 就是白），只在暗色生效，属对比度修复。

---

## 7. 验收

### 7.1 自动验收（`scripts/acceptance/skin-verify.mjs`，28/28 PASS）

```bash
GARDEN_BASE=http://127.0.0.1:3210 node scripts/acceptance/skin-verify.mjs
```

覆盖：首帧皮肤、aurora 亮/暗令牌实测值、`color-scheme`、入口 aria、切换后 `data-skin`/`localStorage`、
路由 / 滚动 / 侧栏宽度 / `history.length` / 未重挂载、切回 `dawn` 令牌归零、5 类脏值、reduce 下最长过渡 ≤ 0.02s、
`theme-switching` 不残留、8 张四态截图、页面无 JS 运行时错误。

### 7.2 截图

`.workbuddy/backups/skin-shots/`：`{dawn,aurora} × {light,dark} × {desktop,mobile}` 共 8 张。

### 7.3 旧主题回归

- `pnpm acceptance:ui`（断点 / 移动端细节 / 四档视口无横向滚动）
- `pnpm acceptance:api`（接口返回结构逐字段不变）
- `git status` 确认 `server/`、`prisma/` 无改动

环境变量：`GARDEN_BASE=http://127.0.0.1:3210`（默认脚本指向 3100）。

---

## 8. 已知限制

1. **`bg-surface/90` 的透明度在 Tailwind 3.4 下失效**（颜色令牌是 `var(--surface)` 纯字符串，`withAlphaVariable` 会丢弃 opacity）。
   旧主题因此是「不透明面 + 无效模糊」。AURORA 用 `--glass` 真 rgba 在 `.app-header` / `.app-rail` 修正，
   但没有改 `tailwind.config.js` 的 `surface` 定义形式——改了会动旧主题全部像素。
2. **`rounded`（4px 默认）68 处不受圆角令牌影响**，AURORA 的圆角语言只覆盖已暴露的 5 档，与旧主题同范围。
3. `StatusBadge.vue` 的 GROWING 徽章（12px）在 `--surface-3` 上 4.30:1，略低于 4.5:1；需改语义色阶，未动。
4. `admin.vue` 三处开关旋钮 `bg-white`，在浅色 accent 皮肤下仍是白点（可辨识，未动）。
5. View Transition 在自绘滚动容器（`main`）上生效：切换时不改滚动、快照与实时内容一致；
   实测无糊感。若未来出现异常，把 `useSkin.ts` 的 `supportsViewTransition` 判定改成 `false` 即整体退回 class 过渡分支。

---

## 9. 回滚

1. 想彻底移除新皮肤：删 `nuxt.config.ts` 的 `css` 数组末项与首帧脚本里的 `data-skin` 两行，删 `skin-aurora.css`；
   其余文件的新增按钮会因 `useSkin` 仍在而无副作用，也可一并删除。
2. 只想禁用切换入口：把 `default.vue` 的 `<SkinToggle>`、`RailNav` 的 Sparkles 按钮、`userMenuItems` 的 `skin` 项去掉即可，
   `useSkin.ts` 不调用就不会写 `data-skin`，页面等价于纯 DAWN。
3. 已经存了 `garden-skin=aurora` 的浏览器：删该键或设为 `dawn` 即回旧主题，无需清缓存。
