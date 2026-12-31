/**
 * UI strings for both supported locales.
 * `en` is the source of truth: its keys define the `TranslationKey` type, so a
 * missing or misspelled key fails type checking.
 */
export const en = {
  'app.name': 'Tuo Agent',

  'sidebar.newSession': 'New session',
  'sidebar.selectWorkspace': 'Select workspace',
  'sidebar.conversations': 'Conversations',
  'sidebar.conversationsEmpty': 'Newest conversation is running now.',
  'sidebar.plugins': 'Plugins',
  'sidebar.pluginsEmpty': 'Everything is a plugin — connect MCP servers and tools here.',
  'sidebar.statusIdle': 'Idle',
  'sidebar.statusWorking': 'Agent is working',
  'sidebar.collapse': 'Collapse sidebar',
  'sidebar.expand': 'Expand sidebar',
  'sidebar.language': 'Language',

  'strip.ready': 'Ready',
  'strip.working': 'Working…',
  'strip.starting': 'Starting…',
  'strip.themeLight': 'Light',
  'strip.themeDark': 'Dark',
  'strip.newSession': 'New session',
  'strip.stop': 'Stop',
  'strip.settings': 'Settings',

  'hero.title': 'What can I do for this workspace?',
  'hero.subtitle':
    'The agent reads, edits and runs commands inside the selected folder. Every step is shown below as it happens.',
  'hero.suggestion1': 'Explain the structure of this repository',
  'hero.suggestion2': 'Find and fix the failing tests',
  'hero.suggestion3': "Draft a release note for today's changes",
  'hero.suggestion4': 'Explain what the current workspace contains',

  'composer.placeholder': 'Ask anything, or describe a task for the agent…',
  'composer.hint': 'Enter to send · Shift+Enter for a new line',
  'composer.sendAs': 'Send as',
  'composer.followUp': 'follow-up',
  'composer.steer': 'steer',
  'composer.stop': 'Stop',
  'composer.send': 'Send',
  'composer.noWorkspace': 'no workspace',
  'composer.workspace': 'Workspace',
  'composer.model': 'Model',
  'composer.thinkingLevel': 'Thinking level',
  'composer.tools': 'Active tools',
  'composer.toolsCount': '{count} tools',
  'composer.queue': 'Queued',

  'process.read': 'Read',
  'process.write': 'Write',
  'process.edit': 'Edit',
  'process.bash': 'Run command',
  'process.grep': 'Search',
  'process.find': 'Find',
  'process.ls': 'List',
  'process.running': 'running',
  'process.done': 'done',
  'process.failed': 'failed',

  'reasoning.title': 'Thinking',

  'stats.input': 'Input tokens',
  'stats.output': 'Output tokens',
  'stats.cost': 'Cost',
  'stats.duration': 'Response time',
  'stats.working': 'working…'
} as const

export type TranslationKey = keyof typeof en

export const zh: Record<TranslationKey, string> = {
  'app.name': 'Tuo Agent',

  'sidebar.newSession': '新建会话',
  'sidebar.selectWorkspace': '选择工作目录',
  'sidebar.conversations': '会话',
  'sidebar.conversationsEmpty': '当前正在运行最新的会话。',
  'sidebar.plugins': '插件',
  'sidebar.pluginsEmpty': '万物皆插件——在这里接入 MCP 服务与工具。',
  'sidebar.statusIdle': '空闲',
  'sidebar.statusWorking': 'Agent 正在工作',
  'sidebar.collapse': '收起侧边栏',
  'sidebar.expand': '展开侧边栏',
  'sidebar.language': '语言',

  'strip.ready': '就绪',
  'strip.working': '执行中…',
  'strip.starting': '启动中…',
  'strip.themeLight': '浅色',
  'strip.themeDark': '深色',
  'strip.newSession': '新建会话',
  'strip.stop': '停止',
  'strip.settings': '设置',

  'hero.title': '这个工作目录能做什么？',
  'hero.subtitle': 'Agent 会在所选目录内读写文件、执行命令，所有步骤都会实时展示在下方。',
  'hero.suggestion1': '解释这个仓库的结构',
  'hero.suggestion2': '定位并修复失败的测试',
  'hero.suggestion3': '为今天的改动起草更新说明',
  'hero.suggestion4': '说明当前工作目录里有什么',

  'composer.placeholder': '提问，或描述一个任务给 Agent…',
  'composer.hint': 'Enter 发送 · Shift+Enter 换行',
  'composer.sendAs': '发送方式',
  'composer.followUp': '后续消息',
  'composer.steer': '即时插入',
  'composer.stop': '停止',
  'composer.send': '发送',
  'composer.noWorkspace': '未选择工作目录',
  'composer.workspace': '工作目录',
  'composer.model': '模型',
  'composer.thinkingLevel': '思考等级',
  'composer.tools': '可用工具',
  'composer.toolsCount': '{count} 个工具',
  'composer.queue': '排队中',

  'process.read': '读取文件',
  'process.write': '写入文件',
  'process.edit': '编辑文件',
  'process.bash': '执行命令',
  'process.grep': '搜索内容',
  'process.find': '查找文件',
  'process.ls': '列出文件',
  'process.running': '执行中',
  'process.done': '完成',
  'process.failed': '失败',

  'reasoning.title': '思考过程',

  'stats.input': '输入 token',
  'stats.output': '输出 token',
  'stats.cost': '费用',
  'stats.duration': '响应耗时',
  'stats.working': '执行中…'
}

export const locales = {
  en: { name: 'English', dict: en },
  zh: { name: '中文', dict: zh }
} as const

export type Locale = keyof typeof locales
