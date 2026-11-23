<script setup lang="ts">
/**
 * 四套骨架各自是独立组件，KeepAlive 按组件类型分别缓存：换风格 = 换挂载树，
 * 不是在同一棵树上改 class。切风格前 useAppVersion 会 flush 当前草稿，
 * 新骨架 onActivated 时再按 data-shell="<name>" 找回滚动位置。
 */
const { appStyle, isV2, appVersion } = useAppVersion()
useHead({ htmlAttrs: { 'data-style': appStyle, 'data-app': appVersion } })
</script>

<template>
  <KeepAlive>
    <AppShellEditorial v-if="appStyle === 'v2-editorial'"><slot /></AppShellEditorial>
    <AppShellWorkbench v-else-if="appStyle === 'v2-workbench'"><slot /></AppShellWorkbench>
    <AppShellMinimal v-else-if="isV2"><slot /></AppShellMinimal>
    <AppShellV1 v-else><slot /></AppShellV1>
  </KeepAlive>
</template>
