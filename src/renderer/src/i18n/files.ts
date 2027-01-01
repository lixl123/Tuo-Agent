import type { Namespace } from './index.js'

/**
 * Feature namespace for the project file pane on the right side of the app.
 * `en` is the source of truth: `zh` must cover exactly the same keys.
 */
const en = {
  'title': 'Files',
  'refresh': 'Refresh files',
  'loading': 'Loading…',
  'empty': 'This folder is empty',
  'retry': 'Retry',
  'noProject': 'Select a project to see its files',
  'missingProject': 'The project folder does not exist on disk.',
  'collapse': 'Hide files pane',
  'expand': 'Show files pane',
  'resize': 'Resize files pane',
  'kind.folder': 'Folder',
  'kind.file': 'File',
  'symlink': 'Link',
  'count': '{count} items',
  'countOne': '1 item',

  'menu.title': 'File actions',
  'menu.reveal': 'Open Containing Folder',
  'menu.openFolder': 'Open in File Manager',
  'menu.openDefault': 'Open with Default App',
  'menu.copyAbsolute': 'Copy Absolute Path',
  'menu.copyRelative': 'Copy Relative Path',

  'hint.openDefault': 'Double-click to open with the default app',

  'error.outside': 'That path is outside the project folder.',
  'error.not_found': 'The folder does not exist.',
  'error.denied': 'Permission denied while reading this folder.',
  'error.not_directory': 'That path is not a folder.',
  'error.unreadable': 'This folder could not be read.'
} as const

const zh: Record<keyof typeof en, string> = {
  'title': '文件',
  'refresh': '刷新文件',
  'loading': '加载中…',
  'empty': '这个文件夹是空的',
  'retry': '重试',
  'noProject': '选择一个项目以查看其中的文件',
  'missingProject': '项目文件夹在磁盘上不存在。',
  'collapse': '收起文件栏',
  'expand': '展开文件栏',
  'resize': '拖动调整文件栏宽度',
  'kind.folder': '文件夹',
  'kind.file': '文件',
  'symlink': '链接',
  'count': '{count} 项',
  'countOne': '1 项',

  'menu.title': '文件操作',
  'menu.reveal': '打开所在目录',
  'menu.openFolder': '在文件管理器中打开',
  'menu.openDefault': '用默认程序打开',
  'menu.copyAbsolute': '复制绝对路径',
  'menu.copyRelative': '复制相对路径',

  'hint.openDefault': '双击用默认程序打开',

  'error.outside': '该路径位于项目文件夹之外。',
  'error.not_found': '文件夹不存在。',
  'error.denied': '没有权限读取该文件夹。',
  'error.not_directory': '该路径不是文件夹。',
  'error.unreadable': '无法读取该文件夹。'
}

export const fileStrings: Namespace = { en, zh }
