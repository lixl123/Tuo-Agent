import type { Namespace } from './index.js'

/**
 * Feature namespace for the settings dialog (model picker + thinking level).
 * `en` is the source of truth: `zh` must cover exactly the same keys.
 */
const en = {
  'title': 'Settings',
  'subtitle': 'Choose the model and thinking level for this workspace.',
  'close': 'Close settings',

  'model.title': 'Model',
  'model.description': 'Models come from your local pi configuration.',
  'model.search': 'Search models',
  'model.clearSearch': 'Clear search',
  'model.loading': 'Loading models…',
  'model.error': 'Could not load the model list.',
  'model.retry': 'Retry',
  'model.empty': 'No models available.',
  'model.noMatches': 'No models match “{query}”.',
  'model.active': 'Active',
  'model.thinking': 'Thinking',
  'model.context': '{size} context',
  'model.count': '{count} models',
  'model.applying': 'Applying…',
  'model.applyFailed': 'Could not switch the model.',

  'thinking.title': 'Thinking level',
  'thinking.description': 'How much the model reasons before answering.',
  'thinking.unsupported': 'The active model does not report thinking support.',
  'thinking.applyFailed': 'Could not change the thinking level.',

  'level.off': 'Off',
  'level.minimal': 'Minimal',
  'level.low': 'Low',
  'level.medium': 'Medium',
  'level.high': 'High',
  'level.xhigh': 'Extra high',
  'level.max': 'Max'
} as const

export type SettingsKey = keyof typeof en

const zh: Record<SettingsKey, string> = {
  'title': '设置',
  'subtitle': '为当前工作目录选择模型与思考等级。',
  'close': '关闭设置',

  'model.title': '模型',
  'model.description': '模型列表来自本机的 pi 配置。',
  'model.search': '搜索模型',
  'model.clearSearch': '清除搜索',
  'model.loading': '正在加载模型…',
  'model.error': '无法加载模型列表。',
  'model.retry': '重试',
  'model.empty': '没有可用模型。',
  'model.noMatches': '没有匹配 “{query}” 的模型。',
  'model.active': '当前',
  'model.thinking': '思考',
  'model.context': '{size} 上下文',
  'model.count': '{count} 个模型',
  'model.applying': '应用中…',
  'model.applyFailed': '无法切换模型。',

  'thinking.title': '思考等级',
  'thinking.description': '模型在回答前进行多少推理。',
  'thinking.unsupported': '当前模型未声明支持思考。',
  'thinking.applyFailed': '无法修改思考等级。',

  'level.off': '关闭',
  'level.minimal': '最低',
  'level.low': '低',
  'level.medium': '中',
  'level.high': '高',
  'level.xhigh': '很高',
  'level.max': '最高'
}

export const settingsStrings: Namespace = { en, zh }
