// scripts/gen-icon.mjs
// Generates the brand PNGs at 16/32/64/128/256 and a multi-resolution
// ICO at build/icon.ico for electron-builder / Windows packaging.
// Run: node scripts/gen-icon.mjs

import { PNG } from 'pngjs'
import toIco from 'to-ico'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const srcDir = join(here, '..', 'src', 'main', 'assets')
mkdirSync(srcDir, { recursive: true })

const C = {
  bg:    [0x10, 0x15, 0x1f],
  text:  [0xe4, 0xe9, 0xf2],
  idle:  [0x6b, 0x72, 0x80],
  busy:  [0xf8, 0x71, 0x71],
  waiting:[0xfb, 0xbf, 0x24],
  ok:    [0x3f, 0xb9, 0x50],
}

function rgba(r,g,b,a=255){ return [r,g,b,a] }

function rasterize(size, x, y) {
  const s = size
  const r = Math.round(s * 0.16)
  function inRoundRect(px, py) {
    if (px < r && py < r) return Math.hypot(r - px, r - py) > r
    if (px >= s - r && py < r) return Math.hypot(px - (s - r - 1), r - py) > r
    if (px < r && py >= s - r) return Math.hypot(r - px, py - (s - r - 1)) > r
    if (px >= s - r && py >= s - r) return Math.hypot(px - (s - r - 1), py - (s - r - 1)) > r
    return false
  }
  if (inRoundRect(x, y)) return [0,0,0,0]
  let [R,G,B,A] = rgba(...C.bg, 255)
  const dotR = s * 0.09
  const dotCx = s * 0.32
  const xs = [s * 0.30, s * 0.50, s * 0.70]
  const colors = [C.ok, C.waiting, C.busy]
  for (let i = 0; i < 3; i++) {
    const cx = dotCx, cy = xs[i]
    const d = Math.hypot(x - cx, y - cy)
    if (d <= dotR) {
      const [r,g,b] = colors[i]
      if (d > dotR - 2) {
        const t = 0.4
        R = Math.round(R*(1-t) + r*t)
        G = Math.round(G*(1-t) + g*t)
        B = Math.round(B*(1-t) + b*t)
        A = 255
      } else {
        R = r; G = g; B = b; A = 255
      }
    }
  }
  return [R, G, B, A]
}

const FONT = {
  C: ['01110','10001','10000','10000','10000','10001','01110'],
  M: ['10001','11011','10101','10001','10001','10001','10001'],
}

function drawGlyph(png, ch, x0, y0, w, h) {
  const g = FONT[ch]
  if (!g) return
  const colW = Math.max(1, Math.round(w / 5))
  const rowH = Math.max(1, Math.round(h / 7))
  for (let row = 0; row < 7; row++) {
    const line = g[row]
    for (let col = 0; col < 5; col++) {
      if (line[col] !== '1') continue
      for (let dy = 0; dy < rowH; dy++) {
        for (let dx = 0; dx < colW; dx++) {
          const px = x0 + col * colW + dx
          const py = y0 + row * rowH + dy
          if (px < 0 || py < 0 || px >= png.width || py >= png.height) continue
          const idx = (py * png.width + px) * 4
          png.data[idx+0] = C.text[0]
          png.data[idx+1] = C.text[1]
          png.data[idx+2] = C.text[2]
          png.data[idx+3] = 255
        }
      }
    }
  }
}

function paintIcon(size) {
  const png = new PNG({ width: size, height: size })
  const s = size
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const px = rasterize(size, x, y)
      png.data[(y * s + x) * 4 + 0] = px[0]
      png.data[(y * s + x) * 4 + 1] = px[1]
      png.data[(y * s + x) * 4 + 2] = px[2]
      png.data[(y * s + x) * 4 + 3] = px[3]
    }
  }
  const fontW = Math.max(1, Math.floor(s / 32))
  const fontH = fontW * 7
  const textX0 = Math.round(s * 0.55)
  const textY0 = Math.round(s * 0.32)
  const letterGap = fontW * 2
  for (let li = 0; li < 'CM'.length; li++) {
    drawGlyph(png, 'CM'[li], textX0 + li * (fontW * 5 + letterGap), textY0, fontW, fontH)
  }
  return png
}

// Generate PNGs for runtime icon use (window icon, etc.)
const pngBuffers = []
for (const size of [256, 128, 64, 32, 16]) {
  const png = paintIcon(size)
  const buf = PNG.sync.write(png)
  pngBuffers.push({ size, png, buf })
  const out = join(srcDir, `icon-${size}.png`)
  writeFileSync(out, buf)
  console.log('wrote', out, buf.length, 'bytes')
}

// Default icon.png (used by BrowserWindow when only one path is supplied).
const png256Buf = PNG.sync.write(paintIcon(256))
writeFileSync(join(srcDir, 'icon.png'), png256Buf)

// Build a multi-resolution .ico for electron-builder / Windows packaging.
// Use 16/32/48/64/256 — classic shell icon set.
const icoSizes = [16, 32, 48, 64, 128, 256]
const icoImages = icoSizes.map(s => paintIcon(s))
const icoBuf = await toIco(icoImages.map(p => PNG.sync.write(p)))
const icoPath = join(srcDir, 'icon.ico')
writeFileSync(icoPath, icoBuf)
console.log('wrote', icoPath, icoBuf.length, 'bytes')
