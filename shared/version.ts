/**
 * 版本号的唯一来源。
 *
 * 发布时改这里 + package.json 的 version，两处必须一致（`scripts/acceptance/*` 里读的是这里的值）。
 * 界面上「设置」页读 `APP_VERSION_LABEL` 显示，不要在组件里再写一份字面量。
 */
export const APP_VERSION = '2.6.2'

export const APP_VERSION_LABEL = `v${APP_VERSION}`
