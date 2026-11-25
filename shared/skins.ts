/**
 * 皮肤清单的**唯一所有者**。
 *
 * 四个消费者，全部从这里读，不要再写第二份字面量：
 * 1. `app/composables/useSkin.ts` —— 类型、白名单、切换状态机；
 * 2. `nuxt.config.ts` 的首帧内联脚本 —— 它必须知道合法 id，否则冷启动会先闪一帧 dawn；
 * 3. `app/components/SkinToggle.vue` / `app/pages/admin.vue` —— 标签与分组；
 * 4. `app/assets/css/skins.css` —— 由 `scripts/design/gen-skins-css.mjs` 从
 *    `docs/design/theme-modes.v2.json` 生成，id 必须与这里的 `SKIN_IDS` 逐字一致。
 *
 * 加一套新皮肤的完整顺序（漏一步的典型症状写在括号里）：
 *   ① 本文件 `SKIN_IDS` + `SKIN_META` 各加一行；
 *   ② `docs/design/theme-modes.v2.json` 加同名 `id`，且 `modes.light` / `modes.dark` 都齐；
 *   ③ `node scripts/design/gen-skins-css.mjs` 重新生成 CSS（漏 ②③：选得中但没样式）；
 *   ④ `node scripts/acceptance/skin-matrix.mjs` 双向校验（漏 ①：有样式但选不中，脏值会被回落）。
 *
 * 为什么 dawn / aurora 的 `nativeMode` 是 `null`：它们本来就用 `html.dark` 自己的一份
 * 暗色规则（`main.css` / `skin-aurora.css` 各自成对）。8 套新主题则是「皮肤自带两态」，
 * 令牌在 `skins.css` 里 `html[data-skin]` 与 `html.dark[data-skin]` 各写一份，
 * `nativeMode` 只用于在 UI 上标注"哪一态是设计原点"，不参与上色。
 */

export const SKIN_IDS = [
  'dawn',
  'aurora',
  'frost',
  'rime',
  'prism',
  'plain',
  'nocturne',
  'paper',
  'carbon',
  'nightglass',
] as const

export type SkinId = (typeof SKIN_IDS)[number]

export type SkinGroup = 'classic' | 'themed'

export type SkinNativeMode = 'light' | 'dark' | null

export interface SkinMeta {
  id: SkinId
  /** 切换器上的短标签（2~3 字，胶囊宽度按它定） */
  label: string
  /** 悬停提示的定语：材质 · 主色 */
  hint: string
  group: SkinGroup
  /** 设计原点所在的那一态；null = 两态都是原生 */
  nativeMode: SkinNativeMode
}

export const SKIN_GROUP_LABEL: Record<SkinGroup, string> = {
  classic: '经典',
  themed: '主题',
}

/** 顺序即切换器与设置页的展示顺序：经典两条在最前，其后按"白 → 暖 → 暗"排 */
export const SKIN_META: readonly SkinMeta[] = [
  { id: 'dawn', label: '经典', hint: '暖纸 · 墨绿', group: 'classic', nativeMode: null },
  { id: 'aurora', label: '流光', hint: '冷雾 · 靛蓝', group: 'classic', nativeMode: null },
  { id: 'frost', label: '雾面', hint: '磨砂 · 云蓝', group: 'themed', nativeMode: 'light' },
  { id: 'rime', label: '琉璃', hint: '毛玻璃 · 靛紫', group: 'themed', nativeMode: 'light' },
  { id: 'prism', label: '流彩', hint: '渐变 · 光谱', group: 'themed', nativeMode: 'light' },
  { id: 'plain', label: '素笺', hint: '纯色 · 极简', group: 'themed', nativeMode: 'light' },
  { id: 'paper', label: '宣纸', hint: '宣纸 · 朱砂', group: 'themed', nativeMode: 'light' },
  { id: 'carbon', label: '终端', hint: '终端 · 青灰', group: 'themed', nativeMode: 'light' },
  { id: 'nocturne', label: '夜航', hint: '深夜 · 荧光绿', group: 'themed', nativeMode: 'dark' },
  { id: 'nightglass', label: '夜琉璃', hint: '暗玻璃 · 夜紫', group: 'themed', nativeMode: 'dark' },
] as const

export const SKIN_KEY = 'garden-skin'

export const SKIN_DEFAULT: SkinId = 'dawn'

const SKIN_ID_SET: ReadonlySet<string> = new Set<string>(SKIN_IDS)

export const isSkinId = (raw: unknown): raw is SkinId =>
  typeof raw === 'string' && SKIN_ID_SET.has(raw)

/**
 * localStorage 是用户能写坏的地方（旧结构、手改、同步工具回放、大小写）。
 * 只认白名单里的值，其余一律静默回落 dawn —— 不报错、不发请求、不清空其它键。
 */
export const normalizeSkin = (raw: unknown): SkinId => (isSkinId(raw) ? raw : SKIN_DEFAULT)

/** 切换器上"下一套"的顺序（星形按钮的轮换也用它，保证与列表顺序一致） */
export const nextSkinId = (current: SkinId): SkinId => {
  const i = SKIN_IDS.indexOf(current)
  return SKIN_IDS[(i + 1) % SKIN_IDS.length] ?? SKIN_DEFAULT
}
