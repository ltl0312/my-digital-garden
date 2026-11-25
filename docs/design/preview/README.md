# 拾光 · 主页主题预览（16 变体）

8 套主题 × 明/暗两态 = 16 个变体。**只渲染设计稿，不碰 `app/` 代码。**

## 文件

| 路径 | 作用 |
| --- | --- |
| `../../homepage-themes.v1.json` | 8 套主题的令牌规格（原生侧，28 个 CSS 变量 + 版式角色） |
| `../theme-modes.v2.json` | **16 变体**令牌快照（原生侧 + 扩展侧），供落码时直接抄 |
| `palettes.mjs` | 8 套的「非原生侧」配色（暗色玻璃、亮色彩纸等），带设计理由 |
| `build-preview.mjs` | 生成 16 个 `<id>-<mode>.html` + `sheet-light.html` + `sheet-dark.html` |
| `contrast.mjs` | 256 项 WCAG 断言（含玻璃卡 alpha 合成），产出 `../theme-contrast-16.md` |
| `shots/` | 截图：16 张 `1440×900`（`<id>-<mode>.png`）+ `sheet-light.png` / `sheet-dark.png` |

## 重建

```bash
node docs/design/preview/build-preview.mjs   # HTML + 令牌快照
node docs/design/preview/contrast.mjs        # 对比度；有 FAIL 则退出码 1
```

## 截图（Windows / Chrome headless）

```bash
"/c/Program Files/Google/Chrome/Application/chrome.exe" \
  --headless=new --disable-gpu --hide-scrollbars \
  --user-data-dir="C:/Users/LTL/AppData/Local/Temp/cp-<id>-<mode>" \
  --force-device-scale-factor=2 --window-size=1440,900 \
  --virtual-time-budget=2500 \
  --screenshot="D:/Code/Nuxt/my-digital-garden/docs/design/preview/shots/<id>-<mode>.png" \
  "file:///D:/Code/Nuxt/my-digital-garden/docs/design/preview/<id>-<mode>.html"
```

联系表要 `--window-size=1440,2020`（2 列 × 4 行，格 659×412，scale 0.4575；1400 只出 3 行）。

**坑**：连续复用同一个 `--user-data-dir` 快速连发会静默丢图（首轮 18 张只出 11 张）。每次用独立目录 + `sleep 0.4`。

## 主题清单

| # | id | 名称 | 路线 | 原生态 |
| --- | --- | --- | --- | --- |
| 01 | `frost` | 雾面拾光 | 磨砂玻璃 | light |
| 02 | `rime` | 琉璃 | 毛玻璃 | light |
| 03 | `prism` | 流彩 | 渐变 | light |
| 04 | `plain` | 素笺 | 纯色极简 | light |
| 05 | `nocturne` | 夜航 | 暗色高对比 | dark |
| 06 | `paper` | 宣纸 | 纸质温暖 | light |
| 07 | `carbon` | 终端青 | 科技冷色 | light |
| 08 | `nightglass` | 夜琉璃 | 暗色毛玻璃 | dark |

## 落码时的 4 个硬阻塞（现在不改，动手前必须先解）

1. `app/composables/useSkin.ts:15` `SkinId` 是 3 字面量联合；`normalizeSkin`（:36-37）只认 `dawn`/`aurora`，脏值静默回落 → 8 个新 id 会被吃掉。
2. `nuxt.config.ts:29` FOUC 内联脚本白名单硬编码 `s==='aurora'||s==='dawn'`。
3. `app/components/SkinToggle.vue:17-37` 是 2 项分段胶囊，8 项溢出，需改 4×2 popover。
4. `app/pages/admin.vue:583` 外观卡的选项列表要同步。

另：`--font-serif` / `--font-mono` 全库被 6 处消费却从未定义；blur 无令牌、7 处硬编码；`skin-aurora.css:178` 的 `.app-header` 规则是死规则（该 class 在 `app/**/*.vue|*.ts` 0 处命中）。

## 真机验收（皮肤已落码后）

```bash
# 1) 结构自检：SKIN_IDS / SKIN_META / theme-modes.v2.json 三方对齐 + skins.css 位置
node scripts/acceptance/skin-matrix.mjs

# 2) 生成 skins.css（改完 palettes 或 spec 后必须重跑）
node scripts/design/gen-skins-css.mjs

# 3) 真机 16 变体截图（需要 dev server；注意必须用 localhost 而不是 127.0.0.1，dev 只监听 [::1]）
GARDEN_BASE=http://localhost:3100 node scripts/acceptance/skin-16-shots.mjs
```

产物：`.workbuddy/backups/skin-16/<id>-<mode>.png`（16 张 2880×1800）、`report.json`（83 项断言）、
`_sheet-light.png` / `_sheet-dark.png`（8 套联系表）、`_toggle-open.png`（切换器弹层）。

截图脚本对每个变体断言：`html[data-skin]`、`html.dark`、计算后的 `--canvas` / `--accent` 与 `theme-modes.v2.json` 逐值相等、
正文卡片 `backdrop-filter` 的 blur/saturate 与规格一致（玻璃三套 24/16/20px，其余 0px）。
