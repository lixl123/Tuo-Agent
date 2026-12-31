/**
 * Feature namespace for the composer image attachments
 * (upload / paste / drag-and-drop). Kept in its own file so this feature
 * never has to touch the shared translation table.
 */
export const imageStrings = {
  en: {
    add: 'Add image',
    addTitle: 'Attach images from your computer — you can also paste or drop them',
    rail: 'Attached images',
    count: '{count} images',
    remove: 'Remove image',
    preview: 'Preview {name}',
    closePreview: 'Close preview',
    previewHint: 'Esc to close',
    dropHint: 'Drop images to attach',
    dropSub: 'PNG, JPG, GIF, WebP or BMP',
    unsupported: 'Only image files can be attached',
    readFailed: 'Could not read {name}',
    pasteFailed: 'Could not read the image from the clipboard',
    pickFailed: 'Could not open the image picker'
  },
  zh: {
    add: '添加图片',
    addTitle: '从电脑选择图片，也可以直接粘贴或拖入',
    rail: '已添加的图片',
    count: '{count} 张图片',
    remove: '移除图片',
    preview: '预览 {name}',
    closePreview: '关闭预览',
    previewHint: '按 Esc 关闭',
    dropHint: '松开鼠标以添加图片',
    dropSub: '支持 PNG、JPG、GIF、WebP、BMP',
    unsupported: '只能添加图片文件',
    readFailed: '无法读取 {name}',
    pasteFailed: '无法读取剪贴板中的图片',
    pickFailed: '无法打开图片选择器'
  }
}
