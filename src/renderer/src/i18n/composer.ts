/**
 * Feature namespace for the composer suggestion menus (`/` skills, `@` files).
 * Kept in its own file so this feature never has to touch the shared
 * translation table.
 */
export const composerStrings = {
  en: {
    skillTitle: 'Skills',
    skillEmpty: 'No skills found — add one under ~/.pi/agent/skills/',
    skillLoading: 'Loading skills…',
    fileTitle: 'Project files',
    fileEmpty: 'No matching files',
    fileLoading: 'Searching files…',
    fileNoProject: 'Open a project to mention files',
    fileMissing: 'Project folder is not available',
    filesTruncated: 'Showing the first {count} matches',
    menuHint: '↑↓ to navigate · Enter or Tab to insert · Esc to close',
    menuLabel: 'Suggestions'
  },
  zh: {
    skillTitle: '技能',
    skillEmpty: '没有可用技能——可在 ~/.pi/agent/skills/ 下添加',
    skillLoading: '正在加载技能…',
    fileTitle: '项目文件',
    fileEmpty: '没有匹配的文件',
    fileLoading: '正在搜索文件…',
    fileNoProject: '先打开一个项目才能引用文件',
    fileMissing: '项目文件夹不可用',
    filesTruncated: '仅显示前 {count} 个匹配项',
    menuHint: '↑↓ 选择 · Enter 或 Tab 插入 · Esc 关闭',
    menuLabel: '建议列表'
  }
}
