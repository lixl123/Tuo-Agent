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
  'hint.openDocument': 'Double-click to open in the app',

  'tabs.label': 'Open documents',
  'tabs.close': 'Close the document',
  'tabs.unsaved': 'The document has unsaved changes',
  'tabs.add': 'New tab',
  'tabs.newConversation': 'New conversation',
  'tabs.newTerminal': 'Terminal shell',
  'tabs.terminal': 'Terminal',

  'error.outside': 'That path is outside the project folder.',
  'error.not_found': 'That path does not exist.',
  'error.denied': 'Permission denied while reading this path.',
  'error.not_directory': 'That path is not a folder.',
  'error.unreadable': 'This path could not be read.',

  'doc.edit': 'Edit',
  'doc.preview': 'Preview',
  'doc.save': 'Save',
  'doc.saveHint': 'Save the document (Cmd/Ctrl+S)',
  'doc.closeFailed': 'The file could not be saved',
  'doc.discard': 'Discard changes and close',
  'doc.conflict': 'This file changed on disk.',
  'doc.reload': 'Reload from disk',
  'doc.overwrite': 'Overwrite',
  'doc.tooLarge': 'This file is too large to open here.',
  'doc.notUtf8': 'This file is not UTF-8 text and cannot be edited.',
  'doc.linkBlocked': 'This link cannot be opened here.',
  'doc.imageMissing': 'Image not found'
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
  'hint.openDocument': '双击在应用内打开',

  'tabs.label': '已打开的文档',
  'tabs.close': '关闭文档',
  'tabs.unsaved': '文档有未保存的改动',
  'tabs.add': '新建页签',
  'tabs.newConversation': '新会话',
  'tabs.newTerminal': '终端 shell',
  'tabs.terminal': '终端',

  'error.outside': '该路径位于项目文件夹之外。',
  'error.not_found': '该路径不存在。',
  'error.denied': '没有权限读取该路径。',
  'error.not_directory': '该路径不是文件夹。',
  'error.unreadable': '无法读取该路径。',

  'doc.edit': '编辑',
  'doc.preview': '预览',
  'doc.save': '保存',
  'doc.saveHint': '保存文档（Cmd/Ctrl+S）',
  'doc.closeFailed': '文件无法保存',
  'doc.discard': '放弃改动并关闭',
  'doc.conflict': '该文件在磁盘上已被改动。',
  'doc.reload': '重新加载',
  'doc.overwrite': '覆盖写入',
  'doc.tooLarge': '文件太大，无法在此打开。',
  'doc.notUtf8': '该文件不是 UTF-8 文本，无法编辑。',
  'doc.linkBlocked': '这个链接无法在此打开。',
  'doc.imageMissing': '图片找不到'
}

export const fileStrings: Namespace = { en, zh }
