/** @type {import('tailwindcss').Config} */
// DAWN 设计语言（spec 第 3 章）：颜色 / 圆角 / 阴影 / 动效全部指向 main.css 里的 CSS 变量，
// 这样亮暗两套只换变量取值，Tailwind 类名无需区分主题。
export default {
  content: ['./app/**/*.{vue,js,ts}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', '"PingFang SC"', '"Microsoft YaHei"', 'system-ui', 'sans-serif'],
        serif: ['"Newsreader"', 'Georgia', '"Songti SC"', '"Noto Serif SC"', '"SimSun"', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', '"PingFang SC"', '"Microsoft YaHei"', 'monospace'],
      },
      colors: {
        // ---- DAWN 语义令牌（亮暗由 CSS 变量切换） ----
        canvas: 'var(--canvas)',
        surface: 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        'surface-3': 'var(--surface-3)',
        line: 'var(--line)',
        // 控件边界专用强描边：--line 对白仅 1.28:1，达不到 WCAG 1.4.11 的 3:1，
        // 所以「线」与「控件边框」拆成两个令牌，可点控件的边框必须用这一个。
        'line-strong': 'var(--line-strong)',
        ink: 'var(--ink)',
        'ink-2': 'var(--ink-2)',
        'ink-3': 'var(--ink-3)',
        accent: 'var(--accent)',
        'accent-text': 'var(--accent-text)',
        'accent-soft': 'var(--accent-soft)',
        seedling: 'var(--seedling)',
        growing: 'var(--growing)',
        evergreen: 'var(--evergreen)',
        danger: 'var(--danger)',

        // ---- 兼容色阶（既有 markup 大量使用，保持可用；色相已对齐 DAWN 强调色） ----
        garden: {
          50: '#f0faf5', 100: '#dcf5e8', 200: '#bbe9d2', 300: '#86d5b1',
          400: '#4bbd8c', 500: '#22a06e', 600: '#0E7C5A', 700: '#0c6849',
          800: '#0a543c', 900: '#084231', 950: '#032219',
        },
        obsidian: {
          950: '#080B11', 900: '#0A0D13', 800: '#11151E', 700: '#151A24', 600: '#1C222E',
        },
      },
      fontSize: {
        // 字号阶梯（spec 3.2）：11 / 12 / 13 / 14 / 15 / 17 / 20 / 24 / 30 / 38 / 46
        // ds-xs = 12px 是全站用得最多的一档（历史上 206 处 text-[12px] 硬写绕过阶梯）；
        // 单给它一个名字而不去覆写 Tailwind 的 xs：覆写会连带改掉 30 处既有 text-xs 的行高。
        'ds-xs': ['12px', { lineHeight: '1.5' }],
        '2xs': ['11px', { lineHeight: '1.5' }],
        '3xs': ['10px', { lineHeight: '1.4' }], // 仅用于存量迁移过渡；界面文字硬性下限 12px
        'ds-sm': ['13px', { lineHeight: '1.6' }],
        'ds-base': ['15px', { lineHeight: '1.6' }],
        'ds-lg': ['17px', { lineHeight: '1.4' }],
        'ds-xl': ['20px', { lineHeight: '1.35' }],
        'ds-2xl': ['24px', { lineHeight: '1.3' }],
        'ds-3xl': ['30px', { lineHeight: '1.25' }],
        'ds-4xl': ['38px', { lineHeight: '1.2' }],
      },
      lineHeight: {
        ui: '1.6',
        summary: '1.75',
        prose: '1.85',
        title: '1.28',
      },
      borderRadius: {
        // DEFAULT：裸 `rounded` 在库里还有 68 处，Tailwind 默认给 4px，
        // 与设计语言（6/8/16/20/999）不同源。这里把它接到 --r-6，
        // 于是两套皮肤下裸 rounded 都自动跟随皮肤圆角阶梯。
        DEFAULT: 'var(--r-6)',
        // 全站只允许这几档圆角：6 / 8 / 16 / 20 / 999
        //   xs      徽标、勾选框、行内 mark 这类小件（6px）
        //   ctl     按钮、输入框、行内控件（8px）
        //   card    卡片、面板、弹层容器（16px）
        //   overlay 模态框、右键菜单（20px）
        //   pill    胶囊（状态、标签、TabBar）
        //   fab     悬浮新建按钮（16px，52×52 下的 squircle）
        xs: 'var(--r-6)',
        ctl: 'var(--r-8)',
        card: 'var(--r-16)',
        overlay: 'var(--r-20)',
        pill: '999px',
        fab: 'var(--r-16)',
      },
      boxShadow: {
        ds1: 'var(--shadow-1)',
        ds2: 'var(--shadow-2)',
        ds3: 'var(--shadow-3)',
      },
      spacing: {
        rail: 'var(--rail-w)',
        header: 'var(--header-h)',
        toc: 'var(--toc-w)',
        measure: 'var(--measure)',
      },
      // v3 的 maxWidth 不继承 spacing，所以 max-w-measure 必须在这里单独声明，
      // 否则 --measure 令牌全库 0 引用（正文容器历史上写死 max-w-[720px]）
      maxWidth: {
        measure: 'var(--measure)',
      },
      transitionTimingFunction: {
        dawn: 'cubic-bezier(0.32, 0.72, 0, 1)',
      },
      transitionDuration: {
        micro: '120ms',
        base: '200ms',
        drawer: '320ms',
      },
      // 自定义动效已删：animate-glow / animate-float / animate-pulse-slow 全库 0 次使用，
      // 只有对应 keyframes 存在，属于死代码。
    },
  },
  plugins: [require('@tailwindcss/typography')],
}
