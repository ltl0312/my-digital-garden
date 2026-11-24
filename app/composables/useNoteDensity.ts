// 列表密度是**全局偏好**，不是某个骨架的私有状态。
//
// 改之前：经典 / A / B 用 `garden-note-density ∈ {standard, compact}`，
// 工作台自己用 `garden-wb-density ∈ {compact, cozy}` —— 两套词表、两套开关，
// 而且「紧凑」在两边指向同一个视觉密度，「舒展/标准」又是一回事：
// 用户切一次模式就得重新认一遍按钮，还可能被留在另一套档位上。
//
// 现在统一成单键单语义：`standard`（宽松，摘要+路径都露）与 `compact`（紧凑，一行一篇）。
// 老工作台存档 `cozy` 读成 `standard`，`compact` 保持 `compact`，不需要用户手动重置。

export type NoteDensity = 'standard' | 'compact'

const STORAGE_KEY = 'garden-note-density'
const LEGACY_WB_KEY = 'garden-wb-density'

// 模块级单例：一个页面里同时挂着的骨架（KeepAlive 下可能有两个）读同一份状态
const density = ref<NoteDensity>('standard')
let hydrated = false

const readSaved = (): NoteDensity | null => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'compact' || saved === 'standard') return saved
    // 兼容工作台旧键：cozy 就是现在的 standard
    const legacy = localStorage.getItem(LEGACY_WB_KEY)
    if (legacy === 'compact') return 'compact'
    if (legacy === 'cozy') return 'standard'
  } catch {
    // 隐私模式 / 禁用 localStorage：静默退回默认，不影响渲染
  }
  return null
}

export const useNoteDensity = (options: { fallback?: NoteDensity } = {}) => {
  const fallback: NoteDensity = options.fallback ?? 'standard'
  const setDensity = (d: NoteDensity) => {
    density.value = d
    try {
      localStorage.setItem(STORAGE_KEY, d)
    } catch {
      // 写失败只是不持久化，当前会话仍然生效
    }
  }
  const toggleDensity = () => setDensity(density.value === 'compact' ? 'standard' : 'compact')

  onMounted(() => {
    // 每个骨架给一个「从没选过时」的默认：工作台天生该是紧凑的，阅读骨架该是宽松的。
    // 但只要用户选过一次，四套模式就都读同一份存档。
    if (!hydrated) {
      hydrated = true
      density.value = readSaved() ?? fallback
      return
    }
    if (readSaved() === null) density.value = fallback
  })

  return { density, setDensity, toggleDensity }
}
