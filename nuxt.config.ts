// https://nuxt.com/docs/api/configuration/nuxt-config
// 皮肤白名单与 useSkin 同源：内联脚本里绝不能出现第二份手写的 id 列表，
// 否则「加了一套皮肤但首帧不认它」会表现为冷启动闪回 dawn（且极难复现）。
import { SKIN_IDS } from './shared/skins'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  app: {
    head: {
      meta: [
        // 显式声明（Nuxt 本会注入一份，这里为了可审计 + 打开 safe-area）：
        // 底部 TabBar 与 FAB 依赖 env(safe-area-inset-bottom)，
        // 而该值只在 `viewport-fit=cover` 下才非 0，否则刘海屏上会被 Home Indicator 压住。
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      ],
      link: [
        // 文件名带 garden 后缀是**为了绕开 CDN 缓存**：阿里云 CDN 会过滤查询串，
        // 旧的 /favicon.svg（绿底圆角方块）以 immutable + max-age=1y 缓存过，改内容也不会回源，
        // 只有换路径才会被当成新对象回源取新文件。换成透明底 SVG 时一并改名。
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon-garden.svg' },
        { rel: 'shortcut icon', href: '/favicon-garden.ico' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap' },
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
  css: ['~/assets/css/main.css', 'katex/dist/katex.min.css', '~/assets/css/skin-aurora.css', '~/assets/css/app-v2.css', '~/assets/css/skins.css'],
  postcss: {
    plugins: {
      tailwindcss: {},
      autoprefixer: {},
    },
  },
})
