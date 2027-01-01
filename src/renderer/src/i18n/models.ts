/**
 * Feature namespace for the model switcher in the composer. Kept in its own
 * file so this feature never has to touch the shared translation table.
 */
export const modelStrings = {
  en: {
    title: 'Model',
    choose: 'Switch model',
    empty: 'No models configured yet.',
    addInSettings: 'Add a model in settings',
    use: 'Use {name}',
    applying: 'Applying…',
    applyFailed: 'Could not switch the model.'
  },
  zh: {
    title: '模型',
    choose: '切换模型',
    empty: '还没有配置模型。',
    addInSettings: '去设置中添加模型',
    use: '使用 {name}',
    applying: '应用中…',
    applyFailed: '无法切换模型。'
  }
}
