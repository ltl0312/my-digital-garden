// https://nuxt.com/docs/api/configuration/nuxt-config
// 皮肤白名单与 useSkin 同源：内联脚本里绝不能出现第二份手写的 id 列表，
// 否则「加了一套皮肤但首帧不认它」会表现为冷启动闪回 dawn（且极难复现）。
import { SKIN_IDS } from './shared/skins'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  app: {
    pageTransition: { name: 'page-fade', mode: 'out-in' },
    head: {
      meta: [
        // 显式声明（Nuxt 本会注入一份，这里为了可审计 + 打开 safe-area）：
        // 底部 TabBar 与 FAB 依赖 env(safe-area-inset-bottom)，
        // 而该值只在 `viewport-fit=cover` 下才非 0，否则刘海屏上会被 Home Indicator 压住。
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      ],
      link: [
        // 文件名带 garden 后缀是为了绕开 CDN 强缓存；已移除阻塞国内首屏的 Google Fonts 外链，
        // 统一使用零延迟系统字体栈（见 tailwind.config.js / main.css）。
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon-garden.svg' },
        { rel: 'shortcut icon', href: '/favicon-garden.ico' },
      ],
      script: [
        {
          // FOUC 防护：body 渲染前同步应用「明暗 + 皮肤」两条轴。
          // 两处判定必须与 useTheme.ts / useSkin.ts 同源同白名单，否则冷启动会先闪一帧旧皮肤：
          //   theme → 'dark' | 'light'（缺省跟随系统 prefers-color-scheme）
          //   skin  → shared/skins.ts 的 SKIN_IDS（缺省/脏值一律不写，由 CSS 的 :root 兜底为 dawn）
          innerHTML: `(function(){try{var K=${JSON.stringify(SKIN_IDS)},d=document.documentElement,t=localStorage.getItem('theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){d.classList.add('dark')}var s=localStorage.getItem('garden-skin');if(K.indexOf(s)>-1){d.setAttribute('data-skin',s)}}catch(e){}})()`, 
        },
      ],
    },
  },
  // skin-aurora.css 必须排在 main.css 之后：它只写 html[data-skin="aurora"] 规则，
  // 特异性(0,2,1 / 0,1,1)足以压过 main.css 的 :root 与 .dark(0,1,0)，
  // 但它内部同属性竞争时依赖"后出现者胜"，放在最后可以覆盖 katex 等第三方样式。
  // skins.css 必须排在**最后**（app-v2.css 之后）：它要用一份选择器同时压过
  //   · main.css / skin-aurora.css 的 :root 与 .dark 令牌
  //   · app-v2.css 里 `html[data-app="v2"] .minimal-header::before` 的 blur(16px)
  // 它只写 html[data-skin="<8 个新 id>"]，不触碰 dawn / aurora。
  // KaTeX CSS 改为由 useKatexStyles 在笔记含数学公式时按需动态加载，避免全站非数学页背负字体与样式体积。
  // JetBrains Mono 仅引入开源自托管 Latin 子集（~20KB/字重，font-display: swap，零外链）。
  css: [
    '@fontsource/jetbrains-mono/latin-400.css',
    '@fontsource/jetbrains-mono/latin-400-italic.css',
    '@fontsource/jetbrains-mono/latin-500.css',
    '@fontsource/jetbrains-mono/latin-600.css',
    '~/assets/css/main.css',
    '~/assets/css/skin-aurora.css',
    '~/assets/css/app-v2.css',
    '~/assets/css/skins.css',
  ],
  postcss: {
    plugins: {
      tailwindcss: {},
      autoprefixer: {},
    },
  },
  // 长任务承载：断链巡检与向量回填都可能跑几十秒，放在 HTTP 请求里会撞超时，
  // 所以落成 Nitro task —— 既能被 `npx nuxi task run <name>` 手动触发，
  // 也能被下面的 cron 定时触发（服务器上由 Nitro 内置调度器执行，不需要额外 crontab）。
  nitro: {
    experimental: { tasks: true },
    scheduledTasks: {
      // 每 6 小时巡检一次断链（只写 data/health/，不动 vault 文件）
      '0 */6 * * *': ['health:scan'],
      // 每天 03:10 增量补向量索引（只处理新增/改过/从没建过的笔记）
      '10 3 * * *': ['embed:backfill'],
      // 每天 04:20 应用内 .gmz 备份（vault + db 逻辑快照），并按保留份数清理老备份
      '20 4 * * *': ['ops:backup']
    }
  },
})
