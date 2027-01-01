import type { Namespace } from './index.js'

/**
 * Feature namespace for projects, conversations and the project overview.
 * `en` is the source of truth: `zh` must cover exactly the same keys.
 */
const en = {
  'nav.projects': 'Projects',
  'nav.home': 'Project overview',

  'sidebar.projects': 'Projects',
  'sidebar.addProject': 'Add project',
  'sidebar.noProjects': 'No projects yet. Add a folder to get started.',
  'sidebar.newSession': 'New conversation',
  'sidebar.noSessions': 'No conversations',
  'sidebar.expandProject': 'Show conversations in {name}',
  'sidebar.collapseProject': 'Hide conversations in {name}',

  'home.title': 'Projects',
  'home.subtitle':
    'Each project is a local folder. The agent works inside it and every conversation belongs to one project.',
  'home.emptyTitle': 'No projects yet',
  'home.emptySubtitle':
    'Add a local folder to create your first project and start a conversation.',
  'home.addProject': 'Add project',
  'home.open': 'Open',
  'home.sessionCount': '{count} conversations',
  'home.sessionCountOne': '1 conversation',
  'home.runningCount': '{count} running',
  'home.missing': 'Folder not found',
  'home.missingDetail':
    'The folder {path} does not exist anymore. Restore it on disk or remove the project.',
  'home.sessions': 'Conversations',

  'project.rename': 'Rename project',
  'project.remove': 'Remove project',
  'project.removeConfirm':
    'Remove "{name}" from Tuo Agent? The folder on disk will not be deleted.',
  'project.namePlaceholder': 'Project name',
  'project.newSession': 'New conversation in {name}',

  'session.untitled': 'New conversation',
  'session.new': 'New conversation',
  'session.rename': 'Rename conversation',
  'session.delete': 'Delete conversation',
  'session.deleteConfirm':
    'Delete "{name}"? This only removes the conversation from Tuo Agent; files on disk are untouched.',
  'session.namePlaceholder': 'Conversation name',
  'session.running': 'Running',
  'session.idle': 'Idle',

  'banner.missingTitle': 'Project folder not found',
  'banner.missingBody':
    'The folder "{path}" does not exist on this computer. Restore the folder or remove the project; other projects keep working.',

  'error.actionFailed': 'Action failed: {reason}',
  'error.dismiss': 'Dismiss'
} as const

const zh: Record<keyof typeof en, string> = {
  'nav.projects': '项目',
  'nav.home': '项目概览',

  'sidebar.projects': '项目',
  'sidebar.addProject': '添加项目',
  'sidebar.noProjects': '还没有项目，添加一个文件夹开始使用。',
  'sidebar.newSession': '新建对话',
  'sidebar.noSessions': '暂无对话',
  'sidebar.expandProject': '展开 {name} 的对话',
  'sidebar.collapseProject': '收起 {name} 的对话',

  'home.title': '项目',
  'home.subtitle': '每个项目对应一个本地文件夹，Agent 在该文件夹内工作，每个对话都属于一个项目。',
  'home.emptyTitle': '还没有项目',
  'home.emptySubtitle': '添加一个本地文件夹创建第一个项目，然后开始对话。',
  'home.addProject': '添加项目',
  'home.open': '打开',
  'home.sessionCount': '{count} 个对话',
  'home.sessionCountOne': '1 个对话',
  'home.runningCount': '{count} 个运行中',
  'home.missing': '文件夹不存在',
  'home.missingDetail': '文件夹 {path} 已不存在，请在磁盘上恢复它，或移除该项目。',
  'home.sessions': '对话',

  'project.rename': '重命名项目',
  'project.remove': '移除项目',
  'project.removeConfirm': '从 Tuo Agent 中移除“{name}”？磁盘上的文件夹不会被删除。',
  'project.namePlaceholder': '项目名称',
  'project.newSession': '在 {name} 中新建对话',

  'session.untitled': '新对话',
  'session.new': '新对话',
  'session.rename': '重命名对话',
  'session.delete': '删除对话',
  'session.deleteConfirm': '删除“{name}”？仅从 Tuo Agent 中移除该对话，不会改动磁盘文件。',
  'session.namePlaceholder': '对话名称',
  'session.running': '运行中',
  'session.idle': '空闲',

  'banner.missingTitle': '项目文件夹不存在',
  'banner.missingBody': '文件夹“{path}”在这台电脑上已不存在。请恢复该文件夹或移除项目；其他项目不受影响。',

  'error.actionFailed': '操作失败：{reason}',
  'error.dismiss': '关闭'
}

export const workspaceStrings: Namespace = { en, zh }
