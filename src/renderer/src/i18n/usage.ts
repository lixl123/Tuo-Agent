import type { Namespace } from './index.js'

/**
 * Feature namespace for the provider quota meter in the sidebar footer.
 * `en` is the source of truth: `zh` must cover exactly the same keys.
 */
const en = {
  'providerUsage': '{provider} usage',
  'refresh': 'Refresh usage',
  'failed': 'Usage unavailable',
  'remaining': '{percent}% left',
  'resets': 'Resets at {time}',
  'window.interval': '5h quota',
  'window.weekly': 'Weekly quota'
} as const

const zh: Record<keyof typeof en, string> = {
  'providerUsage': '{provider} 用量额度',
  'refresh': '刷新用量额度',
  'failed': '用量额度不可用',
  'remaining': '剩余 {percent}%',
  'resets': '{time} 重置',
  'window.interval': '5h 额度',
  'window.weekly': '周额度'
}

export const usageStrings: Namespace = { en, zh }
