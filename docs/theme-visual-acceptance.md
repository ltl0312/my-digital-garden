# 主题视觉验收标准（8 形态）· 可执行清单

适用：`app/pages/index.vue` 主页在 4 骨架 × 亮/暗 = 8 形态下的可访问性与材质可读性判定。
基线：`node scripts/acceptance/theme-contrast.mjs static`（纯令牌层，无需服务与凭据）。
当前基线结论：**HOLD** — 4 变体 × 52 项 = 208 项检查里 **10 项**未达 AA（明细见 §8）。

---

## 1. 8 形态矩阵

三轴正交（`app/composables/useAppVersion.ts:13` `APP_STYLE_META`）：style × skin × theme。
验收锚定 **style × theme 4×2 = 8**，skin 轴（`dawn` / `aurora`）作为附加维度在 §4 玻璃层单列。

| # | 形态 id | style 值 | html 属性 | 主题 | 对应骨架 |
|---|---|---|---|---|---|
| 1 | classic-light | `classic` | 无 `data-app` | light | AppShellV1.vue |
| 2 | classic-dark | `classic` | 同上 | dark | AppShellV1.vue |
| 3 | minimal-light | `v2-minimal` | `data-app="v2"` | light | AppShellMinimal.vue |
| 4 | minimal-dark | `v2-minimal` | 同上 | dark | AppShellMinimal.vue |
| 5 | editorial-light | `v2-editorial` | `data-app="v2"` | light | AppShellEditorial.vue（沉浸临时视图，`isImmersive` 时接管，退场回落 `lastBaseStyle`） |
| 6 | editorial-dark | `v2-editorial` | 同上 | dark | AppShellEditorial.vue |
| 7 | workbench-light | `v2-workbench` | `data-app="v2"` | light | AppShellWorkbench.vue |
| 8 | workbench-dark | `v2-workbench` | 同上 | dark | AppShellWorkbench.vue |

形态切换的三把 localStorage 钥匙（live 模式即按此写入后 reload）：

```
garden-ui-style = classic | v2-minimal | v2-editorial | v2-workbench
theme           = light | dark
garden-skin     = dawn | aurora
```

---

## 2. 判定标尺（先定阈值，再谈观感）

| 类别 | 阈值 | 依据 | 容差 |
|---|---|---|---|
| 正文/UI 文字 | ≥ **4.5 : 1** | WCAG 2.2 SC 1.4.3 AA | 实测差 ≤ **0.15** 记为抗锯齿噪声，不判 FAIL |
| 大号文字 | ≥ **3.0 : 1** | 大号定义：`fontSize ≥ 24px` 或 `≥ 18.66px 且 fontWeight ≥ 700` | 同上 |
| 控件边界 / 图形 | ≥ **3.0 : 1** | SC 1.4.11 非文本对比 | — |
| 焦点环 | ≥ **3.0 : 1**（对相邻背景） | SC 1.4.11 + 2.4.11 | — |
| 装饰性分隔线 | 无下限 | 1px `--line` 是纯装饰，**不得承载信息**（见 §6） | — |
| 触控热区 | ≥ **44 × 44 px** | SC 2.5.5（仓库用 `.tap-y` / `.tap-44` 撑开） | — |
| 界面文字字号 | ≥ **12 px** | 仓库硬下限（`tailwind.config.js` 注释：3xs 10px 仅存量迁移） | — |
| 行高 | 正文 ≥ **1.75**，UI ≥ **1.5**，标题 ≥ **1.25** | SC 1.4.12 文本间距 + 中文可读性 | — |

容差 0.15 的出处：`scripts/acceptance/theme-contrast.mjs` 常量 `TOLERANCE = 0.15`，仅对 **截图实测值** 放宽；令牌层静态计算不得使用容差（`static` 子命令仍会对 4.19/4.5 这类差 0.31 的项判 FAIL）。

---

## 3. 对比度实测方法

两条通路，必须都跑：**令牌层**证明设计意图成立，**像素层**证明落地没跑偏。

### 3.1 采样点表（主页 8 形态逐项打勾）

前景 = 文字实际计算色（`getComputedStyle().color`，不要读 class）；背景 = 该文字所在**最内层不透明/合成后**的面（`hard-light` 或合成链，不能取 body）。

| # | 采样点 | 选择器锚点 | 前景令牌 | 背景令牌 | 阈值 | 备注 |
|---|---|---|---|---|---|---|
| S1 | 顶栏标题 | `header h1`（AppShellV1.vue:393 起的 `<header>`） | `--ink` | 玻璃层合成色 | 4.5 | 玻璃层单独算，见 §4 |
| S2 | 顶栏按钮文字 | `header button span` | `--ink-2` | 同上 | 4.5 | — |
| S3 | 顶栏 12px 元信息 | `header .text-xs` / `.text-ds-xs` | `--ink-3` | 同上 | 4.5 | **当前唯一系统性失败点** |
| S4 | 统计卡数字 | `main .text-ds-3xl` | `--ink` | `--surface` | 4.5 | — |
| S5 | 统计卡标签 | 数字下方 12px | `--ink-3` | `--surface` | 4.5 | 4.76（经典·亮）为全站最紧 PASS |
| S6 | 领域色胶囊 | `DomainChip.vue` | `hue-soft` 文字 | `hue-soft` 14% 底 | 4.5 | 8 个色相逐个查，最差 hue-cross |
| S7 | 状态徽标 | 四态徽标（seedling/growing/evergreen/danger） | 语义色 | 语义色 10% 叠 `--surface-3` | 4.5 | **growing 当前 FAIL** |
| S8 | 主按钮 | `--accent` 填充按钮 | `--accent-ink` | `--accent` / `--accent-grad` 最差端 | 4.5 | 渐变要给两端取最小 |
| S9 | 笔记行标题 | `app/components/v2/NoteList.vue` 行标题 | `--ink` | `--surface` | 4.5 | — |
| S10 | 笔记行摘要 | 行内 `.line-clamp` 段 | `--ink-2` | `--surface` | 4.5 | — |
| S11 | 笔记行 11px 元信息 | NoteList.vue:367 / 373 / 379 / 400 | `--ink-3` | `--surface` | 4.5 | **11px 全部压 ink-3，单列高风险** |
| S12 | 空列表提示 | NoteList.vue:400 | `--ink-3` | `--surface` | 4.5 | — |
| S13 | 焦点环 | `Tab` 到顶栏第一个按钮 | `--accent` outline | 相邻面 | 3.0 | `main.css:196` `:focus-visible{outline:2px solid var(--accent);outline-offset:2px}` |
| S14 | 侧栏选中项 | `RailNav.vue:26` `.app-rail` | `--accent` | `--surface` / 玻璃 | 3.0 | rail 在 aurora 下是玻璃层 |
| S15 | 控件边框 | 输入框 / 下拉 / 卡片边界 | `--line-strong` | `--surface` / `-2` / `-3` | 3.0 | 四面对齐，最薄弱是 `-3` |
| S16 | 命令面板 kbd | `app/components/v2/OmniBar.vue:129` | `--ink-3` | `--surface-2` | 4.5 | 11px + 1px border |
| S17 | 移动端底栏 | `BottomTabBar.vue` | `--ink-2` / `--accent` | `--surface` | 4.5 / 3.0 | 390×844 视口 |
| S18 | 滚动条/分隔线 | `--line` | — | — | 仅记录 | 1.28:1（亮）/ 1.26:1（暗），纯装饰 |

### 3.2 令牌层（静态，秒级，进 CI）

```bash
cd /d/Code/Nuxt/my-digital-garden
node scripts/acceptance/theme-contrast.mjs static      # 默认，退出码 0=PASS 1=FAIL
```

输出 4 个变体 × 52 项，末段打印面分离度（近似 ΔL*）。解析链：`main.css` → `skin-aurora.css`，按 `:root` / `.dark` / `html[data-skin="aurora"]` / `html.dark[data-skin="aurora"]` 四组选择器模拟层叠；颜色支持 hex、`rgb()`、`hsl()`、`color-mix(in srgb, …)`、`var(--x)` 递归。

### 3.3 截图层（像素级 AA 判定，八步）

```bash
# 前置：garden 站点在 3100 端口跑起来，.env.acceptance 里有 GARDEN_ROOT_KEY
GARDEN_BASE=http://localhost:3100 GARDEN_SKINS=dawn,aurora \
  node scripts/acceptance/theme-contrast.mjs live
```

1. **登录态**：打开 `/login`，填 `GARDEN_ROOT_KEY`，等 `!location.pathname.startsWith('/login')`。
2. **逐形态灌状态**：按 §1 写 `garden-ui-style` / `theme` / `garden-skin`，`location.reload()`，等 `document.fonts.ready`。
3. **冻结动效**：注入 `*{animation:none!important;transition:none!important;caret-color:transparent}`，避免采样时文字位移。
4. **取前景几何**：`TreeWalker` 遍历文本节点 → `Range.getBoundingClientRect()`，收 ≤60 个可见矩形（带 `fontSize` / `fontWeight` / `color` / `inHeader`）。仓库里**没有 `data-*` 采样锚点**（`index.vue`、`AppShellV1.vue`、`NoteRow` 均无），所以只能按 Range 几何取样，不能按属性定位。
5. **截 A 图**：`page.screenshot()` 全视口 PNG。
6. **抹字再截 B 图**：给每个采样元素打 `data-theme-probe`，把 `color` 设 `transparent`（保留布局与背景），再截 B。
7. **逐像素配对**：A 图取字形像素，B 图取同坐标背景像素。
   - 字形像素判定：`|ΔRGB| ≥ 24`（任一通道）；单点字形像素 < 8 个则该采样点判「样本不足」跳过并记 WARN。
   - 对比度 = WCAG 相对亮度公式，逐像素求值。
8. **聚合判定**：每采样点取 **最差 5% 分位（pct 0.05）** 作 `worst`、0.5 分位作中位；`worst < 阈值` 即 FAIL。大字判定：`fontSize ≥ 24` 或（`≥ 18.66` 且 `fontWeight ≥ 700`）→ 阈值降为 3.0。

产物：`.workbuddy/backups/theme-shots/{skin}-{viewport}-{candidate}.png` 与 `report.json`；视口 `desktop-1440 = 1440×900`、`mobile-390 = 390×844`，`deviceScaleFactor: 1`（1× 截图才和 CSS px 对齐，2× 会把字形抗锯齿算成像素混合）。

**为什么必须截两张图**：单张截图无法区分「文字自己的颜色」和「文字后面那张图的颜色」——白字压在深色照片上也可能是合规的。抹字前后差分是唯一不依赖 DOM 语义的前景/背景分离法。

---

## 4. 玻璃与模糊层：可读性阈值

### 4.1 真实存在的玻璃层（逐层登记，改代码前先对表）

| 层 | 选择器（真实） | 背景 | 模糊 | 生效形态 |
|---|---|---|---|---|
| 经典顶栏 | `AppShellV1.vue:394` `<header>` `bg-[var(--surface-90)] backdrop-blur` | `--surface-90` = `color-mix(in srgb, var(--surface) 90%, transparent)`（`main.css:103`） | Tailwind `backdrop-blur` | classic ×2 |
| 极简顶栏 | `app-v2.css:24` `html[data-app="v2"] .minimal-header::before` | `var(--glass, color-mix(in srgb, var(--surface) 88%, transparent))` | `blur(16px) saturate(1.6)` | minimal ×2（editorial/workbench 的 v2 顶栏同栈） |
| 侧栏导轨 | `RailNav.vue:26` `.app-rail` ← 覆盖于 `skin-aurora.css:185` | aurora: `color-mix(in srgb, var(--surface) 80%, transparent)`；dawn: `bg-surface` 不透明 | `blur(18px) saturate(160%)` | aurora ×2 |
| 工作台返回条 | `AppShellWorkbench.vue:469` `.wb-back` | `color-mix(in srgb, var(--canvas) 92%, transparent)` | `blur(8px)` | workbench ×2 |
| 详情浮层 | `V2NoteDetail.vue:134` / `workbench/WorkbenchNote.vue:123` / `AppShellEditorial.vue:231` | 各自 `--surface-glass` 档 | `blur(8px)` / `blur(6px)` / `blur(10px)` | 局部 |

玻璃 alpha 令牌现值：`--glass` 亮 `#FFFFFF 74%`、暗 `#101827 74%`（`skin-aurora.css:47` / `:110`）；`--surface-glass` 亮 `rgba(255,255,255,.82)`、暗 `rgba(17,21,30,.84)`（`main.css:416` / `:421`）；aurora 覆盖为 `rgba(255,255,255,.74)` / `rgba(7,10,18,.76)`（`skin-aurora.css:378` / `:383`）。

### 4.2 死规则（先修这个，否则任何玻璃验收都是空转）

`skin-aurora.css:178` 的 `html[data-skin="aurora"] .app-header { background: var(--glass); backdrop-filter: blur(18px) saturate(165%); border-bottom-color: var(--glass-border); }` — **`.app-header` 在全仓 `app/**/*.vue` 与 `app/**/*.ts` 中 0 处命中**（`grep -rn "app-header" app --include=*.vue --include=*.ts` 返回空）。即：流光皮肤的顶栏玻璃规则从未落地到经典/极简骨架的 `<header>` 上，只有 `.app-rail`（RailNav.vue:26）真正吃到 `--glass-border`。

处置：改选择器为真实存在的锚点（建议给 `AppShellV1.vue:393` 的 `<header>` 与 `AppShellMinimal.vue:89` 的 `<header>` 加 `class="app-header"`，或把规则改成 `html[data-skin="aurora"] header:not(.wb-bar):not(.minimal-header)::before`），并同时处理 `@supports` 回退（`skin-aurora.css:369` 那段的 `background: var(--surface)` 现在也只对 `.app-rail` 生效）。

### 4.3 阈值：玻璃层允许挂什么字

玻璃后面是什么，页面控制不了（笔记标题、图片、代码块都可能滚过顶栏）。所以按**最坏背景**定档：亮色玻璃压近黑内容 `#191C22`，暗色玻璃压纯白 `#FFFFFF`。

设玻璃合成色 = `alpha·glass + (1-alpha)·backdrop`（sRGB 空间合成，再算相对亮度），要求最紧的文字仍 ≥ 4.5:1，解出 alpha 下限：

| 玻璃上的文字 | 令牌 | 亮色所需 alpha | 暗色所需 alpha |
|---|---|---|---|
| 主文字 | `--ink` | 0.55（现 0.74 足够） | 0.62（现 0.74 足够） |
| 次要文字 | `--ink-2` | **0.75**（现 0.74 差一点） | **0.77**（现 0.74 差一点） |
| 辅助文字 | `--ink-3` | **0.90** | **0.88** |
| 主色文字 | `--accent-text` | **0.90** | **0.88** |

结论（可直接写进评审意见）：

- **亮色玻璃上允许 `--ink` 与 `--ink-2`**（实测最坏背景：`ink 11.45`、`ink-2 5.05~5.14`，均有余量）。`--ink-3`（3.46~3.67）与 `--accent-text`（3.95~4.19）一律不上玻璃——顶栏的 12px 元信息改用 `--ink-2`。
- **暗色玻璃分皮肤看**：`dawn` 的 `--surface-glass` 是 `rgba(17,21,30,.84)`，`ink-2` 实测 **5.24** ✓；`aurora` 的 `--glass` 只有 `74%`，`ink-2` 实测 **3.71** ✗——流光暗色玻璃上连次要文字都不合格，只有 `--ink`（实测 6.78）能用。即：**流光暗色必须把 `--glass` 抬到 ≥ 78%（实测 0.77 时 4.61），或顶栏文字统一 `--ink`**。
- 若坚持在玻璃上放 `--ink-3`/`--accent-text`，alpha 必须提到 **亮 0.90 / 暗 0.88**；这基本等于放弃玻璃质感，此时应改成「滚动后切不透明面」（scroll 阈值切 `background: var(--surface)`）。
- 「把 `--ink-3` 换成 `--ink-2`」这一刀在亮色和 `dawn` 暗色都能直接过线，**唯独救不了流光暗色**——流光暗色的修法只有抬 alpha 或换 `--ink`，两个都别省。

现有实测值（`static` 输出，最坏背景列；`--ink-2` 一项为新增检查）：

```
dawn-light    PASS 5.14 | ink-2 / glass@最不利内容        #4c545f on #d3d3d5
dawn-light    FAIL 3.67 | ink-3 / glass@最不利内容        #616a77 on #d3d3d5
dawn-light    FAIL 4.19 | accent-text / glass@最不利内容  #0c6e4f on #d3d3d5
dawn-dark     PASS 5.24 | ink-2 / glass@最不利内容        #a8b1c1 on #373a42
dawn-dark     FAIL 3.35 | ink-3 / glass@最不利内容        #828ca0 on #373a42
aurora-light  PASS 5.05 | ink-2 / glass@最不利内容        #3c4860 on #bfc0c2
aurora-light  FAIL 3.46 | ink-3 / glass@最不利内容        #55607a on #bfc0c2
aurora-light  FAIL 3.95 | accent-text / glass@最不利内容  #3f49c0 on #bfc0c2
aurora-dark   FAIL 3.71 | ink-2 / glass@最不利内容        #a9b6cc on #4e545f
aurora-dark   FAIL 2.49 | ink-3 / glass@最不利内容        #8794ac on #4e545f
aurora-dark   FAIL 3.91 | accent-text / glass@最不利内容  #a8b6ff on #4e545f
```

同一批文字压**纯画布**（无内容滚过）时全部 PASS（dawn-light ink-3 5.38、aurora-dark ink-3 6.00）—— 这说明失败不是配色错，而是**材质选型在最坏内容下必然崩**。

### 4.4 模糊的可读性附加判定（截图级）

光有对比度不够，模糊会把字形边缘糊掉。三项硬指标：

1. **模糊半径上限**：`blur ≤ 20px`。现值 18px（顶栏）/ 16px（极简）/ 8px（返回条）均合规；超 20px 时 12px 文字在小字号下会与背景纹理不可分。
2. **模糊层必须挂独立图层**：只允许 `::before` / `backdrop-filter` 于伪元素。`app-v2.css:21` 的注释写明原因——模糊挂在容器上时，容器内每次重绘（OmniBar 每按一键）都会重算整条背景模糊。验收时用 DevTools 的 Paint flashing 或 `Rendering → Layer borders` 确认模糊层在合成层，不在主绘制列表里。
3. **无 `backdrop-filter` 时必须退化**：`@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` 分支里背景要变成不透明 `var(--surface)`（`app-v2.css:39`、`skin-aurora.css:368` 已有）。验收方法：DevTools 里临时禁用 `backdrop-filter`（或在 `chrome://flags` 关 GPU 合成），重截一次顶栏，文字对比度必须与不透明面板一致。

### 4.5 玻璃层的焦点环

焦点环画在不透明层上，但视觉上落在玻璃边缘。判定用 `--accent` 对**玻璃合成后**的色（最坏背景列）≥ 3.0。实测均通过（最紧 `--accent / surface-3` 4.51 ~ 8.73），但若按 §4.2 修完死规则后玻璃 alpha 下降，需重跑 `static` 复验。

---

## 5. 字号与行高下限

| 用途 | 字号 | 行高 | 令牌（`tailwind.config.js`） | 状态 |
|---|---|---|---|---|
| 界面文字硬下限 | 12 px | 1.5 → 18 px | `ds-xs` 12/1.5 | 合规 |
| 过渡档（仅存量） | 11 px | 1.5 → 16.5 px | `2xs` 11/1.5 | **15 处存量，需清理**（§5.1） |
| 禁用档 | 10 px | — | `3xs` 10/1.4 | 已清零（0 处） |
| UI 正文 | 13 px | 1.6 → 20.8 px | `ds-sm` 13/1.6 | 合规 |
| 正文 | 15 px | 1.6 → 24 px（阅读态用 `--lh-prose` 1.85 → 27.75 px） | `ds-base` 15/1.6 | 合规 |
| 大正文 | 17 px | 1.4 → 23.8 px | `ds-lg` 17/1.4 | 合规 |
| 小标题 | 20 px | 1.35 → 27 px | `ds-xl` 20/1.35 | 合规 |
| 标题 | 24 / 30 / 38 px | 1.3 / 1.25 / 1.2 | `ds-2xl` / `ds-3xl` / `ds-4xl` | 合规 |
| 统计数字 | 38 px | 1.2 → 45.6 px | `ds-4xl` | 合规 |

全局根字号固定 `html { font-size: 16px }`（`main.css` 注释：改成 15px 会把 `text-xs` 压到 11.25px，跌破 12px 下限）。**任何形态都不得改根字号。**

行高令牌：`--lh-ui 1.6`、`--lh-summary 1.75`、`--lh-prose 1.85`、`--lh-title 1.28`。

### 5.1 11px 存量清单（15 处，全部压在 `--ink-3`）

| 文件:行 | 内容 | 风险 |
|---|---|---|
| `app/components/AppShellWorkbench.vue:303` | 刷新按钮 `<span class="text-2xs">刷新</span>` | 11px + 独立热区 |
| `app/components/v2/NoteList.vue:367` | 目录面包屑 `hidden sm:inline text-2xs text-ink-3` | 4.5 档最紧 |
| `app/components/v2/NoteList.vue:373` | 标签行 `text-2xs text-ink-3` | 同 |
| `app/components/v2/NoteList.vue:379` | 成熟度 `text-2xs text-ink-3` | 同 |
| `app/components/v2/NoteList.vue:400` | 空列表提示 `text-2xs text-ink-3` | 同 |
| `app/components/v2/OmniBar.vue:129` | `kbd` 提示 `text-2xs text-ink-3` | 11px + 1px `--line` 边框（1.28:1） |
| `app/components/v2/OmniBar.vue:156` | 命中目录 `text-2xs text-ink-3` | 同 |
| `app/components/v2/OmniBar.vue:176` | 命令 hint `text-2xs text-ink-3` | 同 |
| `app/components/v2/OmniBar.vue:185` | 底部状态条 `text-2xs text-ink-3` | 同 |
| 其余 6 处 | 同类元信息 | 同 |

判定规则：
- 11px 若为**纯装饰性缩写**（≤ 4 字、可省略）→ 允许，但必须 `--ink-2` 以上；
- 11px 若承载**可用信息**（目录名、标签名、空态提示）→ 必须升到 `ds-xs` 12px；这是主页信息密度最该先动的一刀。

`--ink-3` 在 12px 下的最紧背景是 `--surface-3`：经典·亮 **4.76**（余量 0.26）、经典·暗 4.71、流光·亮 4.6x、流光·暗 5.11。**任何一个形态把 `--surface-3` 调亮 2% 就会跌破 4.5**，所以 `--surface-3` 冻结。

---

## 6. 边框与阴影：白底 / 暗底最差条件矩阵

### 6.1 1px 边框（`--line` vs `--line-strong`）

| 背景面 | `--line`（装饰） | `--line-strong`（1.4.11 控件边界） | 判定 |
|---|---|---|---|
| 白底 `--surface` #FFFFFF | **1.28 : 1** | 3.57（经典·亮）/ 4.22（流光·亮） | line 不可承载信息 |
| 白底 `--surface-2` | 1.24 : 1 | 3.39 / 4.00 | 同上 |
| 白底 `--surface-3` | 1.18 : 1 | **3.10 / 3.63** | line-strong 最薄弱，仍 ≥3.0 |
| 白底 `--canvas` | 1.25 : 1 | 3.24 / 3.83 | — |
| 暗底 `--surface` #11151E | **1.26 : 1** | 3.67（经典·暗）/ 3.87（流光·暗） | 结构性最差 |
| 暗底 `--surface-2` | 1.22 : 1 | 3.50 / 3.66 | — |
| 暗底 `--surface-3` | 1.15 : 1 | **3.20 / 3.29** | 全矩阵最低，余量仅 0.2 |
| 暗底 `--canvas` | 1.30 : 1 | 3.90 / 4.16 | — |

判定与处置：
- `--line`（`#E6E3D9` / `#222A37`）在 8 形态全部 ≈ **1.2–1.3 : 1**，只能做**装饰性分隔**。任何「靠边框表达状态」的地方（输入框、选中、可点击卡片边界、`kbd` 外框）必须用 `--line-strong`。
- `--line-strong` 全矩阵最紧 `3.10`（经典·亮 × surface-3）。**这是 3:1 的绝对底线，不许下调**；若某骨架需要更轻的边界，改用「`--surface-3` 面差 + 无边框」而不是把 line-strong 调淡。
- 暗色下 `--line-strong` 三面（3.67 / 3.50 / 3.20）都比亮色低，但都过线；`--line-strong` 在暗色不得低于 `#5B6A7D`（更低就跌破 3.0）。

### 6.2 阴影（`--shadow-1/2/3`）

| 形态 | 令牌 | 合成后对比背景 | 判定 |
|---|---|---|---|
| 亮色 | `--shadow-1` rgba(25,28,34,.06) | #F1F1F2 于 #FFFFFF → **1.13 : 1** | 不足以单独建层级 |
| 亮色 | `--shadow-2` rgba(25,28,34,.16) | ≈ 1.36 : 1 | 仅增强，不建层级 |
| 亮色 | `--shadow-3` rgba(25,28,34,.28) | ≈ 1.66 : 1 | 浮层可用 |
| 暗色 | `--shadow-1` rgba(0,0,0,.4) | ≈ 1.09 : 1 | **不可见** |
| 暗色 | `--shadow-2` rgba(0,0,0,.6) | ≈ 1.11 : 1 | **不可见** |
| 暗色 | `--shadow-3` rgba(0,0,0,.75) | ≈ 1.14 : 1 | **不可见** |

暗色下阴影压在 `#11151E` 上得到 `#070809`，与背景只差 1.1 : 1 —— 人眼在低亮度环境下基本分辨不出。所以**暗色层级禁靠阴影**，必须用「面明度差」或「1px 半透明白 ring」建层级。

实测面分离度（近似 ΔL*，`static` 末段输出）：

| 形态 | surface/canvas | surface-2/canvas | surface-3/surface |
|---|---|---|---|
| 经典·亮 | 4.1 | **1.9** | 6.0 |
| 经典·暗 | **3.0** | 4.8 | 4.8 |
| 流光·亮 | 4.2 | **1.9** | 6.4 |
| 流光·暗 | **3.7** | 5.9 | 5.7 |

判定阈值：**卡片/面板与所在画布的 ΔL\* ≥ 3** 才允许「无边框、纯面差」建层级；`surface-2 vs canvas` 在亮色只有 **1.9** → 亮色下所有 `--surface-2` 面板**必须带 1px `--line`**，否则与画布糊在一起。经典·暗 `surface vs canvas` 3.0 刚好压线，`--shadow` 又不可见 → 必须配 1px `--line` 或白色 2~3% ring（流光暗已有 `--shadow` 带白 ring，参数见 `skin-aurora.css` 暗色阴影定义）。

### 6.3 最差条件检查清单（8 形态 × 4 条，逐条打勾）

1. **白底最差**：`--line` 在 `--surface-3` 上是否被用来表达「可点击/已选中」？→ 若是，判 HOLD。
2. **暗底最差**：面板层级是否只靠 `--shadow`？→ 若是，判 HOLD（ΔL* 需 ≥3 或补 1px ring）。
3. **纯白/纯黑极端**：把页面内容换成纯黑图（亮色）或纯白图（暗色），顶栏文字是否仍 ≥4.5？→ 见 §4。
4. **禁用 GPU 合成**：关掉 `backdrop-filter` 后顶栏是否退化为不透明面且文字对比度不变？→ 见 §4.4。

---

## 7. 截图级 AA 的判定纪律

| 项目 | 规则 |
|---|---|
| 截图倍率 | `deviceScaleFactor: 1`。2× 截图会把字形抗锯齿像素混成中间色，导致实测对比度虚高。 |
| 视口 | `1440×900`（desktop）与 `390×844`（mobile），两档都必须出结果。 |
| 字形像素判定 | `|ΔRGB| ≥ 24`（任一通道），单采样点字形像素 < 8 判「样本不足」→ WARN，不算 PASS。 |
| 聚合分位 | 取最差 **5%** 分位，不取平均。抗锯齿会让平均分虚高 15–40%。 |
| 容差 | 实测差 ≤ 0.15 判 PASS（噪声）；令牌层无容差。 |
| 状态覆盖 | 每个形态至少 4 态：默认 / hover / focus-visible / 空数据（`/api/notes` 返回空）。空数据态用 `EmptyState.vue`。 |
| 不允许的取证方式 | 只截一张图、只取平均、用 DevTools 的色板取色（会取到抗锯齿混合色）、用 `--accent` 令牌值代替实际计算色。 |

**PASS 的完整定义**（四条全满足才算形态 PASS）：
1. `static` 该变体 52/52 全过（含容差）；
2. `live` 桌面 + 移动两视口，所有采样点 `worst ≥ 阈值`，无「样本不足」；
3. 玻璃层上的文字按 §4.3 分档：亮色与 `dawn` 暗色只放 `--ink`/`--ink-2`；`aurora` 暗色要么只放 `--ink`，要么 `--glass` ≥ 78%；`--ink-3`/`--accent-text` 上玻璃需 alpha ≥ 亮 0.90 / 暗 0.88；
4. §6.3 四条最差条件全部通过。

---

## 8. 当前实测记录（2026-11-24 23:27，`static`）

| 形态 | 达标 | 失败 | 门禁 |
|---|---|---|---|
| 经典 · 亮 | 49 / 52 | 3 | **HOLD** |
| 经典 · 暗 | 51 / 52 | 1 | **HOLD** |
| 流光 · 亮 | 49 / 52 | 3 | **HOLD** |
| 流光 · 暗 | 49 / 52 | 3 | **HOLD** |

10 项失败分两类，根因两个：

**A. 玻璃层放错字色（8 项，根因：材质选型 + 死规则）**
```
dawn-light    3.67  ink-3 / glass@最不利内容        #616a77 on #d3d3d5
dawn-light    4.19  accent-text / glass@最不利内容  #0c6e4f on #d3d3d5
dawn-dark     3.35  ink-3 / glass@最不利内容        #828ca0 on #373a42
aurora-light  3.46  ink-3 / glass@最不利内容        #55607a on #bfc0c2
aurora-light  3.95  accent-text / glass@最不利内容  #3f49c0 on #bfc0c2
aurora-dark   3.71  ink-2 / glass@最不利内容        #a9b6cc on #4e545f
aurora-dark   2.49  ink-3 / glass@最不利内容        #8794ac on #4e545f
aurora-dark   3.91  accent-text / glass@最不利内容  #a8b6ff on #4e545f
```
修法（按皮肤分开处理，别一刀切）：
- `dawn`（亮/暗）与 `aurora` 亮：**玻璃上的 `--ink-3` / `--accent-text` 换成 `--ink-2`**。实测换完为 5.14 / 5.24 / 5.05，全过。
- `aurora` 暗：换 `--ink-2` 也只到 3.71 → 必须把 `--glass`（`skin-aurora.css:110`，现 `#101827 74%`）抬到 **≥ 78%**，或顶栏文字一律 `--ink`。
- 所有皮肤：先修 `skin-aurora.css:178` 的死选择器，否则上面两条改了也不落到真的 `<header>` 上。

**B. `growing` 徽标自身 10% 底（2 项，根因：语义色直接当文字色压自己的浅底）**
```
dawn-light   4.30  growing / growing-10-over-surface-3  #0b6e99 on #dae2e0
aurora-light 4.27  growing / growing-10-over-surface-3  #0b6e99 on #d3e1ef
```
修法：徽标文字改用已存在的 `--growing-ink`（亮 `#0A5C80` / 暗 `#5CC4EC`，`main.css` 补丁区）。
复算：`#0A5C80 on #dae2e0` = **5.58 : 1** ✓；`--growing` 本体 `#0B6E99` 只用于描边/图标/进度条，不用于文字。

> 注：这两项只在**亮色**失败。暗色下 `--growing` 是 `#5CC4EC`，本身够亮，同样规则仍应统一到 `--growing-ink`，避免下次改色又踩。

其余 3 项失败在 `dawn` 侧同源（`growing` 徽标 + 两条玻璃），已在上面覆盖。

**全站最紧的 PASS（改任何令牌前先看这张表，动了就会跌破）**

| 项 | 值 | 余量 |
|---|---|---|
| 经典·亮 `ink-3 / surface-3` | 4.76 | 0.26 |
| 经典·亮 `seedling-10` 徽标 | 4.62 | 0.12 |
| 流光·亮 `hue-soft` 最差（hue-cross） | 4.82 | 0.32 |
| 经典·亮 `hue-soft` 最差（hue-cross） | 4.76 | 0.26 |
| 经典·暗 `line-strong / surface-3` | 3.20 | 0.20 |
| 流光·暗 `line-strong / surface-3` | 3.29 | 0.29 |
| 经典·亮 `line-strong / surface-3` | 3.10 | 0.10（全站最紧） |

---

## 9. 门禁流程

```bash
# 1) 令牌层（必须全绿，秒级）
node scripts/acceptance/theme-contrast.mjs static || exit 1

# 2) 截图层（需 3100 端口 + GARDEN_ROOT_KEY）
GARDEN_BASE=http://localhost:3100 GARDEN_SKINS=dawn,aurora \
  node scripts/acceptance/theme-contrast.mjs live || exit 1

# 3) 材质回退（关掉 backdrop-filter 后重跑一遍截图层）
#    Chrome 启动参数加 --disable-gpu-compositing，或在 DevTools Rendering 面板关掉层合成
```

判定：
- 退出码 `0` 且 §7 四条 PASS 定义全满足 → **PASS**
- 任一 FAIL 或存在「样本不足」未解释 → **HOLD**，附失败行原文（不要只写「有对比度问题」）
- 只改令牌不改 `live` 证据 → 不接受（令牌层通过≠落地通过，`--surface-90` 就是活例子：变量写着 `color-mix(…90%)`，Tailwind 3.4 下实际渲染不透明）

**已登记缺陷（按修复顺序）**

| # | 位置 | 现状 | 修法 | 验证 |
|---|---|---|---|---|
| 1 | `skin-aurora.css:178` | `.app-header` 选择器 0 命中，流光顶栏玻璃是死规则 | 给真实 `<header>` 加 `.app-header` 或改选择器 | `static` + 截图层顶栏采样 |
| 2 | `skin-aurora.css:369` | 同一死规则的 `@supports` 回退也失效 | 随 #1 一起改 | 关 GPU 合成重截 |
| 3 | 顶栏 12px 元信息 | `--ink-3` 上玻璃，最坏 2.49（流光暗） | 改 `--ink-2`：dawn/流光亮后为 5.14/5.24/5.05 | S3 采样点 |
| 4 | `skin-aurora.css:110` `--glass` | 只有 74%，`--ink-2` 在玻璃上实测 3.71 | 抬到 ≥78%（0.77 时 4.61），或顶栏文字统一 `--ink` | `static` 的 `ink-2 / glass@最不利内容` |
| 5 | `growing` 徽标 | 4.30 / 4.27 | 文字换 `--growing-ink`（复算 5.58） | S7 采样点 |
| 6 | `AppShellV1.vue:394` | `bg-[var(--surface-90)]` 在 Tailwind 3.4 下渲染为不透明面 | 换 `bg-[var(--surface-glass)]`（真 rgba） | 计算样式 alpha=0.82 |
| 7 | 15 处 11px | 全部压 `--ink-3` | 信息性文字升 `ds-xs` 12px | §5.1 |
| 8 | `--shadow-1/2/3` | 暗色不可见（1.09–1.14:1） | 暗色面板补 1px ring 或面差 ≥3 ΔL* | §6.2 |

---

## 10. 一页速查

- 文字 4.5，大字/控件/焦点环 3.0，容差 0.15（仅截图层）。
- 玻璃上只放 `--ink` / `--ink-2`；流光暗色连 `--ink-2` 都要抬 `--glass` 到 ≥78%，`--ink-3`/`--accent-text` 上玻璃需 alpha ≥ 亮 0.90 / 暗 0.88。
- `--line` 只有 1.2–1.3:1，纯装饰；控件边界只认 `--line-strong`（下限 3.10）。
- 暗色阴影等于没有；层级靠 ΔL* ≥ 3 的面差或 1px ring。
- 界面文字 ≥12px，正文行高 ≥1.75，UI ≥1.5，根字号锁 16px。
- 截图必须 1× 倍率、双视口、抹字差分、取最差 5% 分位。
- 现在 4 个形态全 HOLD，52 项里 10 项失败，先修 §9 的 #1–#4。
