import { onMounted, watch } from 'vue'

/**
 * 记住一组字符串（展开的目录路径、展开的标签组名）。
 * 关键优化：同一 stateKey 无论被多少个递归组件（如 FileTree）调用，只注册**一份**防抖落盘器，
 * 避免展开 N 层目录时单次点击触发 N 次同步 localStorage.setItem。
 */
const parseList = (raw: string | null): string[] => {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
  } catch {
    return []
  }
}

const listWatchers = new Set<string>()
const listTimers = new Map<string, ReturnType<typeof setTimeout>>()
const flagWatchers = new Set<string>()

export function useStickyList(stateKey: string, storageKey: string) {
  const list = useState<string[]>(stateKey, () => [])
  const restored = useState<boolean>(`${stateKey}:restored`, () => false)

  const schedulePersist = () => {
    if (!import.meta.client || !restored.value) return
    const prev = listTimers.get(storageKey)
    if (prev) clearTimeout(prev)
    listTimers.set(
      storageKey,
      setTimeout(() => {
        listTimers.delete(storageKey)
        try {
          localStorage.setItem(storageKey, JSON.stringify(list.value))
        } catch { /* ignore */ }
      }, 150)
    )
  }

  onMounted(() => {
    if (!restored.value) {
      const saved = parseList(localStorage.getItem(storageKey))
      if (saved.length) list.value = saved
      restored.value = true
    }
  })

  if (import.meta.client && !listWatchers.has(stateKey)) {
    listWatchers.add(stateKey)
    watch(list, schedulePersist)
  }

  const has = (key: string) => list.value.includes(key)
  const toggle = (key: string) => {
    list.value = has(key) ? list.value.filter((k) => k !== key) : [...list.value, key]
  }
  const add = (keys: string[]) => {
    const next = new Set(list.value)
    keys.forEach((k) => next.add(k))
    if (next.size !== list.value.length) list.value = [...next]
  }
  const clear = () => { list.value = [] }

  return { list, has, toggle, add, clear }
}

export function useStickyFlag(stateKey: string, storageKey: string) {
  const flag = useState<boolean>(stateKey, () => false)
  const restored = useState<boolean>(`${stateKey}:restored`, () => false)

  onMounted(() => {
    if (!restored.value) {
      const raw = localStorage.getItem(storageKey)
      if (raw === '1') flag.value = true
      else if (raw === '0') flag.value = false
      restored.value = true
    }
  })

  if (import.meta.client && !flagWatchers.has(stateKey)) {
    flagWatchers.add(stateKey)
    watch(flag, (v) => {
      if (!import.meta.client || !restored.value) return
      try { localStorage.setItem(storageKey, v ? '1' : '0') } catch { /* ignore */ }
    })
  }

  return flag
}
