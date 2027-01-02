import MarkdownIt from 'markdown-it'

/**
 * Markdown renderer for the document view. The output reuses the `md-*` class
 * names the stylesheet already defines for the chat renderer.
 *
 * Raw HTML is not parsed (`html: false`), so the rendered markup can never
 * carry script or event-handler payloads from the file being viewed.
 */
const renderer = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: false,
  breaks: false
})

const escapeHtml = renderer.utils.escapeHtml

renderer.renderer.rules.heading_open = (tokens, idx) => {
  const level = tokens[idx].tag.slice(1)
  return `<h${level} class="md-heading level-${level}">`
}

renderer.renderer.rules.paragraph_open = (tokens, idx) =>
  tokens[idx].hidden ? '' : '<p class="md-paragraph">'

renderer.renderer.rules.paragraph_close = (tokens, idx) =>
  tokens[idx].hidden ? '' : '</p>\n'

renderer.renderer.rules.bullet_list_open = () => '<ul class="md-list">\n'

// The start number of a list that does not begin at 1 (`5. five`) is kept:
// dropping it would renumber the list from 1.
renderer.renderer.rules.ordered_list_open = (tokens, idx) => {
  const start = tokens[idx].attrGet('start')
  return `<ol class="md-list"${start === null ? '' : ` start="${escapeHtml(String(start))}"`}>\n`
}

renderer.renderer.rules.code_inline = (tokens, idx) =>
  `<code class="md-inline-code">${escapeHtml(tokens[idx].content)}</code>`

renderer.renderer.rules.fence = (tokens, idx) =>
  `<pre class="md-code"><code>${escapeHtml(tokens[idx].content)}</code></pre>\n`

renderer.renderer.rules.strong_open = () => '<strong class="md-strong">'

renderer.renderer.rules.table_open = () => '<div class="md-table-wrap"><table class="md-table">'

renderer.renderer.rules.table_close = () => '</table></div>\n'

/** Render markdown source to HTML for the document view. */
export function renderMarkdown(text: string): string {
  return renderer.render(text ?? '')
}
