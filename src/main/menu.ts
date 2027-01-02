import type { MenuItemConstructorOptions } from 'electron'

/** The two locales the application menu is translated into. */
export type MenuLocale = 'en' | 'zh'

/**
 * The menu labels live here rather than in the renderer's i18n namespaces:
 * the application menu is built by the main process, which cannot reach the
 * renderer's translation tables.
 *
 * Every item carries a label. Items that have a `role` (the edit menu, the
 * application menu, the window menu) keep the role for their behaviour, but
 * the label decides what the user reads: macOS would otherwise title them in
 * the system's own language, which is not necessarily the language of the
 * interface.
 */
const labels: Record<MenuLocale, Record<string, string>> = {
  en: {
    file: 'File',
    edit: 'Edit',
    view: 'View',
    window: 'Window',
    help: 'Help',
    about: 'About',
    services: 'Services',
    hide: 'Hide',
    hideOthers: 'Hide Others',
    unhide: 'Show All',
    quit: 'Quit',
    close: 'Close Window',
    undo: 'Undo',
    redo: 'Redo',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    pasteAndMatchStyle: 'Paste and Match Style',
    delete: 'Delete',
    selectAll: 'Select All',
    minimize: 'Minimize',
    zoom: 'Zoom',
    front: 'Bring All to Front',
    reload: 'Reload',
    forceReload: 'Force Reload',
    developerTools: 'Toggle Developer Tools',
    actualSize: 'Actual Size',
    zoomIn: 'Zoom In',
    zoomOut: 'Zoom Out',
    resetZoom: 'Reset Zoom',
    toggleFullScreen: 'Toggle Full Screen',
    repository: 'Project Repository'
  },
  zh: {
    file: '文件',
    edit: '编辑',
    view: '视图',
    window: '窗口',
    help: '帮助',
    about: '关于',
    services: '服务',
    hide: '隐藏',
    hideOthers: '隐藏其他',
    unhide: '显示全部',
    quit: '退出',
    close: '关闭窗口',
    undo: '撤销',
    redo: '重做',
    cut: '剪切',
    copy: '拷贝',
    paste: '粘贴',
    pasteAndMatchStyle: '粘贴并匹配样式',
    delete: '删除',
    selectAll: '全选',
    minimize: '最小化',
    zoom: '缩放',
    front: '前置全部窗口',
    reload: '重新加载',
    forceReload: '强制重新加载',
    developerTools: '开发者工具',
    actualSize: '实际大小',
    zoomIn: '放大',
    zoomOut: '缩小',
    resetZoom: '恢复默认缩放',
    toggleFullScreen: '全屏',
    repository: '项目仓库'
  }
}

/** Map an operating system locale onto one of the application's locales. */
export function localeFromOs(locale: string): MenuLocale {
  return locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

/** Coerce an arbitrary locale string into a supported one. */
export function menuLocale(value: string): MenuLocale {
  return value === 'zh' ? 'zh' : 'en'
}

export interface MenuTemplateOptions {
  /** Title of the macOS application menu. */
  appName: string
  /** True on macOS, where the application menu and the window menu exist. */
  isMac: boolean
  /** Called when the user picks the repository entry in the help menu. */
  onOpenRepository: () => void
}

/**
 * Build the application menu. Every item carries a label, so the menu reads
 * in the language of the interface and not in the language of the operating
 * system; the items that have a `role` keep the standard behaviour.
 */
export function buildMenuTemplate(
  locale: MenuLocale,
  options: MenuTemplateOptions
): MenuItemConstructorOptions[] {
  const text = labels[locale]
  const template: MenuItemConstructorOptions[] = []

  if (options.isMac) {
    template.push({
      label: options.appName,
      submenu: [
        { role: 'about', label: `${text.about} ${options.appName}` },
        { type: 'separator' },
        { role: 'services', label: text.services },
        { type: 'separator' },
        { role: 'hide', label: `${text.hide} ${options.appName}` },
        { role: 'hideOthers', label: text.hideOthers },
        { role: 'unhide', label: text.unhide },
        { type: 'separator' },
        { role: 'quit', label: `${text.quit} ${options.appName}` }
      ]
    })
  }

  template.push({
    label: text.file,
    submenu: options.isMac
      ? [{ role: 'close', label: text.close }]
      : [
          { role: 'quit', label: text.quit },
          { type: 'separator' },
          { role: 'close', label: text.close }
        ]
  })

  template.push({
    label: text.edit,
    submenu: [
      { role: 'undo', label: text.undo },
      { role: 'redo', label: text.redo },
      { type: 'separator' },
      { role: 'cut', label: text.cut },
      { role: 'copy', label: text.copy },
      { role: 'paste', label: text.paste },
      { role: 'pasteAndMatchStyle', label: text.pasteAndMatchStyle },
      { role: 'delete', label: text.delete },
      { type: 'separator' },
      { role: 'selectAll', label: text.selectAll }
    ]
  })

  template.push({
    label: text.view,
    submenu: [
      {
        role: 'reload',
        label: text.reload,
        accelerator: 'CmdOrCtrl+R'
      },
      {
        role: 'forceReload',
        label: text.forceReload,
        accelerator: 'Shift+CmdOrCtrl+R'
      },
      {
        role: 'toggleDevTools',
        label: text.developerTools,
        accelerator: options.isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I'
      },
      { type: 'separator' },
      {
        role: 'resetZoom',
        label: text.actualSize,
        accelerator: 'CmdOrCtrl+0'
      },
      {
        role: 'zoomIn',
        label: text.zoomIn,
        accelerator: 'CmdOrCtrl+Plus'
      },
      {
        role: 'zoomOut',
        label: text.zoomOut,
        accelerator: 'CmdOrCtrl+Minus'
      },
      { type: 'separator' },
      // macOS adds its own full screen entry to the view menu, so a second
      // one here would show the command twice.
      ...(options.isMac
        ? []
        : ([
            {
              role: 'togglefullscreen',
              label: text.toggleFullScreen,
              accelerator: 'F11'
            }
          ] as MenuItemConstructorOptions[]))
    ]
  })

  if (options.isMac) {
    template.push({
      label: text.window,
      submenu: [
        { role: 'minimize', label: text.minimize },
        { role: 'zoom', label: text.zoom },
        { type: 'separator' },
        { role: 'front', label: text.front }
      ]
    })
  }

  template.push({
    label: text.help,
    submenu: [
      { role: 'about' },
      { type: 'separator' },
      {
        label: text.repository,
        click: options.onOpenRepository
      }
    ]
  })

  return template
}
