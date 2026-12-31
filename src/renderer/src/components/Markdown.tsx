import React from 'react'

/**
 * Lightweight markdown renderer: headings, bullet lists, paragraphs, inline
 * code and fenced code blocks. Enough for agent answers without pulling in a
 * full markdown dependency.
 */
export function Markdown({ text }: { text: string }): React.JSX.Element {
  const blocks = parse(text ?? '')
  return (
    <>
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading':
            return (
              <h3 key={index} className={`md-heading level-${block.level}`}>
                {renderInline(block.content)}
              </h3>
            )
          case 'code':
            return (
              <pre key={index} className="md-code">
                <code>{block.content}</code>
              </pre>
            )
          case 'list':
            return (
              <ul key={index} className="md-list">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{renderInline(item)}</li>
                ))}
              </ul>
            )
          case 'table':
            return (
              <div key={index} className="md-table-wrap">
                <table className="md-table">
                  <thead>
                    <tr>
                      {block.header.map((cell, cellIndex) => (
                        <th key={cellIndex}>{renderInline(cell)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex}>{renderInline(cell)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          default:
            return (
              <p key={index} className="md-paragraph">
                {renderInline(block.content)}
              </p>
            )
        }
      })}
    </>
  )
}

type Block =
  | { type: 'paragraph'; content: string }
  | { type: 'heading'; level: number; content: string }
  | { type: 'code'; content: string; language: string }
  | { type: 'list'; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] }

function parse(text: string): Block[] {
  const blocks: Block[] = []
  const lines = text.split('\n')
  let paragraph: string[] = []
  let code: string[] = []
  let language = ''
  let inCode = false
  let list: string[] = []

  const flushParagraph = (): void => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', content: paragraph.join('\n') })
      paragraph = []
    }
  }
  const flushList = (): void => {
    if (list.length > 0) {
      blocks.push({ type: 'list', items: list })
      list = []
    }
  }
  const flushAll = (): void => {
    flushParagraph()
    flushList()
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()

    if (trimmed.startsWith('```')) {
      if (inCode) {
        blocks.push({ type: 'code', content: code.join('\n'), language })
        code = []
        inCode = false
      } else {
        flushAll()
        language = trimmed.slice(3).trim()
        inCode = true
      }
      continue
    }

    if (inCode) {
      code.push(line)
      continue
    }

    // pipe table: a header row followed by a separator row
    if (trimmed.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      flushAll()
      const header = splitRow(trimmed)
      const rows: string[][] = []
      let cursor = index + 2
      while (cursor < lines.length && lines[cursor].trim().includes('|')) {
        rows.push(splitRow(lines[cursor].trim()))
        cursor += 1
      }
      blocks.push({ type: 'table', header, rows })
      index = cursor - 1
      continue
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed)
    if (heading) {
      flushAll()
      blocks.push({ type: 'heading', level: heading[1].length, content: heading[2] })
      continue
    }

    const bullet = /^[-*+]\s+(.*)$/.exec(trimmed)
    if (bullet) {
      flushParagraph()
      list.push(bullet[1])
      continue
    }

    if (trimmed.length === 0) {
      flushAll()
      continue
    }

    flushList()
    paragraph.push(line)
  }

  if (inCode && code.length > 0) {
    blocks.push({ type: 'code', content: code.join('\n'), language })
  }
  flushAll()
  return blocks
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('-')) return false
  return /^\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?$/.test(trimmed)
}

function splitRow(line: string): string[] {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function renderInline(content: string): React.JSX.Element {
  const parts = content.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return (
            <code key={index} className="md-inline-code">
              {part.slice(1, -1)}
            </code>
          )
        }
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={index} className="md-strong">
              {part.slice(2, -2)}
            </strong>
          )
        }
        return <React.Fragment key={index}>{part}</React.Fragment>
      })}
    </>
  )
}
