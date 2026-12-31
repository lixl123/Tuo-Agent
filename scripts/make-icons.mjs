/**
 * Generates the Tuo Agent app icons (no external image dependencies).
 *
 * The mark: a rounded-square tile with a deep-blue gradient and a white
 * "T" monogram (agent) plus a four-point spark (AI).
 *
 * Outputs:
 *   build/logo.svg        vector source of the mark
 *   build/icon.png        512x512 raster (Linux/other + dev window icon)
 *   build/icon.ico        multi-resolution Windows icon
 *   build/icon.icns       macOS icon set (PNG-encoded entries)
 *   src/renderer/public/logo.svg + logo.png   renderer assets
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const buildDir = path.join(root, 'build')
const publicDir = path.join(root, 'src', 'renderer', 'public')

/* ------------------------------------------------------------------ *
 * PNG encoding
 * ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

/** Encode an RGBA byte array as a PNG buffer. */
function encodePng(width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0 // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1
    )
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // colour type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/* ------------------------------------------------------------------ *
 * Geometry (signed distance fields, design space = 1024 units)
 * ------------------------------------------------------------------ */

const sdCircle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r

const sdRoundRect = (x, y, cx, cy, hw, hh, r) => {
  const qx = Math.abs(x - cx) - (hw - r)
  const qy = Math.abs(y - cy) - (hh - r)
  const ax = Math.max(qx, 0)
  const ay = Math.max(qy, 0)
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(ax, ay) - r
}

const sdSegment = (x, y, ax, ay, bx, by, r) => {
  const pax = x - ax
  const pay = y - ay
  const bax = bx - ax
  const bay = by - ay
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / (bax * bax + bay * bay)))
  return Math.hypot(pax - bax * h, pay - bay * h) - r
}

/** Vesica (lens) shape: intersection of two circles stacked along an axis. */
const sdLens = (x, y, cx, cy, halfW, halfH, vertical) => {
  const R = (halfW + halfH) / 2
  const d = (halfH - halfW) / 2
  const c1 = vertical ? [cx, cy + d] : [cx + d, cy]
  const c2 = vertical ? [cx, cy - d] : [cx - d, cy]
  return Math.max(
    Math.hypot(x - c1[0], y - c1[1]) - R,
    Math.hypot(x - c2[0], y - c2[1]) - R
  )
}

/* ------------------------------------------------------------------ *
 * The mark
 * ------------------------------------------------------------------ */

const DESIGN = 1024

// Tile
const TILE = { cx: 512, cy: 512, hw: 464, hh: 464, r: 224 }
// "T" monogram: crossbar + stem, drawn as capsules.
const CROSSBAR = { ax: 300, ay: 356, bx: 724, by: 356, r: 54 }
const STEM = { ax: 512, ay: 356, bx: 512, by: 736, r: 54 }
// Four-point spark (union of two lenses) at the lower right.
const SPARK = { cx: 748, cy: 750, a: 92, b: 104, p: 0.62 }

/** Distance field of the four-point spark (concave-sided star). */
function sdSpark(x, y) {
  const p = SPARK.p
  const dx = Math.abs(x - SPARK.cx) / SPARK.a
  const dy = Math.abs(y - SPARK.cy) / SPARK.b
  const r = Math.pow(Math.pow(dx, p) + Math.pow(dy, p), 1 / p)
  return (r - 1) * Math.min(SPARK.a, SPARK.b)
}

/** Trace the spark outline by ray casting from its centre (it is star-shaped). */
function sparkPolygon(steps = 240) {
  const points = []
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    let lo = 0
    let hi = 400
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2
      if (sdSpark(SPARK.cx + dx * mid, SPARK.cy + dy * mid) <= 0) lo = mid
      else hi = mid
    }
    points.push([SPARK.cx + dx * lo, SPARK.cy + dy * lo])
  }
  return points
}

const GRAD_TOP = [104, 148, 255]
const GRAD_BOTTOM = [45, 78, 201]
const GLYPH = [255, 255, 255]
const SPARK_COLOR = [214, 227, 255]

function lerp(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ]
}

/**
 * Render the mark at an arbitrary size.
 * @param {number} size output edge length in pixels
 * @param {number} ss supersampling factor per axis
 */
function renderMark(size, ss = 4) {
  const big = size * ss
  const scale = DESIGN / big
  const acc = new Float32Array(size * size * 4)

  for (let sy = 0; sy < big; sy++) {
    // design-space coordinate of the supersample centre
    const dy = (sy + 0.5) * scale
    for (let sx = 0; sx < big; sx++) {
      const dx = (sx + 0.5) * scale

      let r = 0
      let g = 0
      let b = 0
      let a = 0

      const tile = sdRoundRect(dx, dy, TILE.cx, TILE.cy, TILE.hw, TILE.hh, TILE.r)
      if (tile <= 0) {
        const t = Math.min(1, Math.max(0, (dx + dy) / (DESIGN * 2)))
        const base = lerp(GRAD_TOP, GRAD_BOTTOM, t)
        r = base[0]
        g = base[1]
        b = base[2]
        a = 255

        const monogram = Math.min(
          sdSegment(dx, dy, CROSSBAR.ax, CROSSBAR.ay, CROSSBAR.bx, CROSSBAR.by, CROSSBAR.r),
          sdSegment(dx, dy, STEM.ax, STEM.ay, STEM.bx, STEM.by, STEM.r)
        )
        if (monogram <= 0) {
          r = GLYPH[0]
          g = GLYPH[1]
          b = GLYPH[2]
        }

        if (sdSpark(dx, dy) <= 0) {
          r = SPARK_COLOR[0]
          g = SPARK_COLOR[1]
          b = SPARK_COLOR[2]
        }
      }

      const px = (sx / ss) | 0
      const py = (sy / ss) | 0
      const idx = (py * size + px) * 4
      acc[idx] += r * (a / 255)
      acc[idx + 1] += g * (a / 255)
      acc[idx + 2] += b * (a / 255)
      acc[idx + 3] += a
    }
  }

  const samples = ss * ss
  const out = Buffer.alloc(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const alpha = acc[i * 4 + 3] / samples
    const norm = alpha > 0 ? 255 / acc[i * 4 + 3] : 0
    out[i * 4] = Math.round(Math.min(255, acc[i * 4] * norm))
    out[i * 4 + 1] = Math.round(Math.min(255, acc[i * 4 + 1] * norm))
    out[i * 4 + 2] = Math.round(Math.min(255, acc[i * 4 + 2] * norm))
    out[i * 4 + 3] = Math.round(alpha)
  }
  return out
}

/* ------------------------------------------------------------------ *
 * ICO container (PNG-compressed entries)
 * ------------------------------------------------------------------ */

/**
 * Encode an RGBA buffer as an ICO "DIB" entry (BITMAPINFOHEADER + BGRA pixels
 * + 1bpp AND mask). Windows tooling such as electron-builder handles this
 * format more reliably than PNG-compressed entries.
 */
function encodeDib(size, rgba) {
  const headerSize = 40
  const xorSize = size * size * 4
  const maskStride = Math.ceil(size / 32) * 4
  const maskSize = maskStride * size

  const dib = Buffer.alloc(headerSize + xorSize + maskSize)
  dib.writeUInt32LE(headerSize, 0)
  dib.writeInt32LE(size, 4) // width
  dib.writeInt32LE(size * 2, 8) // height (XOR + AND)
  dib.writeUInt16LE(1, 12) // planes
  dib.writeUInt16LE(32, 14) // bit count
  dib.writeUInt32LE(0, 16) // compression: BI_RGB
  dib.writeUInt32LE(xorSize + maskSize, 20)

  // BGRA, bottom-up
  let p = headerSize
  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      dib[p++] = rgba[i + 2]
      dib[p++] = rgba[i + 1]
      dib[p++] = rgba[i]
      dib[p++] = rgba[i + 3]
    }
  }

  // AND mask: 1 = transparent
  for (let y = size - 1; y >= 0; y--) {
    const row = Buffer.alloc(maskStride)
    for (let x = 0; x < size; x++) {
      const alpha = rgba[(y * size + x) * 4 + 3]
      if (alpha < 8) row[x >> 3] |= 0x80 >> (x & 7)
    }
    row.copy(dib, p)
    p += maskStride
  }

  return dib
}

/* ------------------------------------------------------------------ *
 * ICNS container (macOS)
 * ------------------------------------------------------------------ */

/**
 * Encode PNG-based icon entries into an Apple `.icns` container.
 * @param {{type: string, size: number}[]} entries icon type + pixel size
 */
function buildIcns(entries) {
  const chunks = entries.map((entry) => {
    const data = encodePng(entry.size, entry.size, renderMark(entry.size, entry.size <= 64 ? 8 : 4))
    const header = Buffer.alloc(8)
    header.write(entry.type, 0, 4, 'latin1')
    header.writeUInt32BE(data.length + 8, 4)
    return Buffer.concat([header, data])
  })

  const body = Buffer.concat(chunks)
  const header = Buffer.alloc(8)
  header.write('icns', 0, 4, 'latin1')
  header.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([header, body])
}

function buildIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(entries.length, 4)

  const dir = Buffer.alloc(16 * entries.length)
  let offset = header.length + dir.length
  entries.forEach((entry, index) => {
    const at = index * 16
    dir[at] = entry.size >= 256 ? 0 : entry.size
    dir[at + 1] = entry.size >= 256 ? 0 : entry.size
    dir[at + 2] = 0
    dir[at + 3] = 0
    dir.writeUInt16LE(1, at + 4)
    dir.writeUInt16LE(32, at + 6)
    dir.writeUInt32LE(entry.data.length, at + 8)
    dir.writeUInt32LE(offset, at + 12)
    offset += entry.data.length
  })

  return Buffer.concat([header, dir, ...entries.map((entry) => entry.data)])
}

/* ------------------------------------------------------------------ *
 * Vector source
 * ------------------------------------------------------------------ */

const sparkPath = sparkPolygon()
  .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
  .join(' ')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" role="img" aria-label="Tuo Agent">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6894FF"/>
      <stop offset="1" stop-color="#2D4EC9"/>
    </linearGradient>
  </defs>
  <rect x="48" y="48" width="928" height="928" rx="224" fill="url(#tile)"/>
  <g fill="#FFFFFF">
    <rect x="300" y="302" width="424" height="108" rx="54"/>
    <rect x="458" y="302" width="108" height="488" rx="54"/>
  </g>
  <path fill="#D6E3FF" d="${sparkPath}Z"/>
</svg>
`

/* ------------------------------------------------------------------ *
 * Main
 * ------------------------------------------------------------------ */

fs.mkdirSync(buildDir, { recursive: true })
fs.mkdirSync(publicDir, { recursive: true })

fs.writeFileSync(path.join(buildDir, 'logo.svg'), SVG)
fs.writeFileSync(path.join(publicDir, 'logo.svg'), SVG)

const png512 = renderMark(512)
fs.writeFileSync(path.join(buildDir, 'icon.png'), encodePng(512, 512, png512))

const png256 = renderMark(256)
fs.writeFileSync(path.join(publicDir, 'logo.png'), encodePng(256, 256, png256))

const icoSizes = [16, 24, 32, 48, 64, 128, 256]
const icoEntries = icoSizes.map((size) => ({
  size,
  data: encodeDib(size, renderMark(size, size <= 32 ? 8 : 4))
}))
fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(icoEntries))

// macOS icon set: 16/32/64/128/256/512/1024 plus the @2x variants.
const icnsEntries = [
  { type: 'ic11', size: 32 },
  { type: 'ic12', size: 64 },
  { type: 'ic13', size: 256 },
  { type: 'ic14', size: 512 },
  { type: 'ic07', size: 128 },
  { type: 'ic08', size: 256 },
  { type: 'ic09', size: 512 },
  { type: 'ic10', size: 1024 }
]
fs.writeFileSync(path.join(buildDir, 'icon.icns'), buildIcns(icnsEntries))

console.log(
  `icons written: build/icon.ico (${icoSizes.join(', ')}), build/icon.icns, build/icon.png (512), src/renderer/public/logo.{svg,png}`
)
