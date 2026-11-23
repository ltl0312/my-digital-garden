/**
 * 编辑态单源（跨壳共享）
 *
 * 为什么抽出来：V1 外壳里写的是 useState('shell-editor-open')，V2 的底部导航也要读同一个语义
 * （编辑时整条底栏让位给编辑器操作条）。两套壳若各写一份 useState，键名漂移就会出现
 * "V2 底栏在编辑时没隐藏"这类只在某一版复现的缺陷。
 */
export const useEditorState = () => {
  const editorOpen = useState<boolean>('shell-editor-open', () => false)
  return { editorOpen }
}
