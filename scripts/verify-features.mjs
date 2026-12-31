/**
 * Verifies the two new features against the pi SDK the app embeds:
 *  1. model listing / switching / thinking level
 *  2. image attachments (data URL -> pi ImageContent -> model)
 *
 *   node scripts/verify-features.mjs
 */
import { createAgentSession, SessionManager } from '@earendil-works/pi-coding-agent'
import zlib from 'node:zlib'

/** Build a real 64x64 red PNG (solid colour) with a minimal encoder. */
function makePng(width = 64, height = 64) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  let offset = 0
  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0 // filter byte
    offset += 1
    for (let x = 0; x < width; x += 1) {
      raw[offset] = 220 // R
      raw[offset + 1] = 40 // G
      raw[offset + 2] = 40 // B
      offset += 3
    }
  }

  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([length, body, crc])
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // colour type: truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer) {
  let crc = -1
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return crc ^ -1
}

const png = makePng()
const dataUrl = `data:image/png;base64,${png.toString('base64')}`
const comma = dataUrl.indexOf(',')
const imageContent = { type: 'image', data: dataUrl.slice(comma + 1), mimeType: 'image/png' }
console.log('png bytes:', png.length)

const { session } = await createAgentSession({
  cwd: process.cwd(),
  sessionManager: SessionManager.inMemory()
})

try {
  await session.bindExtensions({})
  console.log('active model :', `${session.model?.provider}/${session.model?.id}`)

  // 1) model listing + switching
  const models = await session.modelRuntime.getAllAvailable()
  console.log('available models:', models.length)
  for (const model of models.slice(0, 6)) {
    console.log('  -', `${model.provider}/${model.id}`, model.name ?? '', model.reasoning ? '(thinking)' : '')
  }

  const other = models.find((model) => model.id !== session.model?.id)
  if (other) {
    await session.setModel(other)
    console.log('switched model:', `${session.model?.provider}/${session.model?.id}`)
  }
  session.setThinkingLevel('low')
  console.log('thinking level:', session.thinkingLevel)

  // 2) image attachment
  session.subscribe((event) => {
    if (event.type === 'message_update') {
      const delta = event.assistantMessageEvent
      if (delta.type === 'text_delta') process.stdout.write(delta.delta)
    }
  })
  await session.prompt('Describe this attached image in one short sentence.', { images: [imageContent] })

  // Prove the image really entered the transcript (and not just the prompt text).
  const lastUser = [...session.messages].reverse().find((message) => message.role === 'user')
  const blocks = Array.isArray(lastUser?.content) ? lastUser.content : []
  console.log('\nuser message blocks:', blocks.map((block) => block.type).join(', ') || '(text only)')
  const imageBlock = blocks.find((block) => block.type === 'image')
  console.log('image block present:', Boolean(imageBlock), imageBlock ? `mime=${imageBlock.mimeType} bytes=${Math.round((imageBlock.data?.length ?? 0) * 0.75)}` : '')
} finally {
  session.dispose()
}
