// scripts/gen-icon.mjs
// One-shot generator for app window/tray icons. Run with: node scripts/gen-icon.mjs
// Produces app/src/main/assets/icon-{256,128,64,32,16}.png plus icon.ico (Windows).
// Pure-JS PNG via pngjs; no native deps.

import { PNG } from 'pngjs'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outDir = join(here, '..', 'src', 'main', 'assets')
mkdirSync(outDir, { recursive: true })

// Theme palette aligned with index.html --busy / --waiting / --idle / --error / --bg / --text.
const C = {
  bg:    [0x10, 0x15, 0x1f],
  text:  [0xe4, 0xe9, 0xf2],
  // Cool gray base dot
  idle:  [0x6b, 0x72, 0x80],
  busy:  [0xf8, 0x71, 0x71],
  waiting:[0xfb, 0xbf, 0x24],
  ok:    [0x3f, 0xb9, 0x50],
}

// RGBA pixel helper
function rgba(r,g,b,a=255){ return [r,g,b,a] }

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
  // Second pass: render "CM" letters — needs the now-initialized png.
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

function rasterize(size, x, y) {
  const s = size
  // 1. solid dark panel background with rounded corner
  const r = Math.round(s * 0.16)
  // corner mask
  function inRoundRect(px, py) {
    const x = px, y = py
    if (x < r && y < r) return Math.hypot(r - x, r - y) > r
    if (x >= s - r && y < r) return Math.hypot(x - (s - r - 1), r - y) > r
    if (x < r && y >= s - r) return Math.hypot(r - x, y - (s - r - 1)) > r
    if (x >= s - r && y >= s - r) return Math.hypot(x - (s - r - 1), y - (s - r - 1)) > r
    return false
  }
  // outside rounded corners = transparent
  if (inRoundRect(x, y)) return [0,0,0,0]
  // bg
  let [R,G,B,A] = rgba(...C.bg, 255)
  // 2. three light bulbs stacked vertically (left third of icon, centered horizontally)
  // For an icon we just show a stacked-dots indicator.
  const dotR = s * 0.09
  const dotCx = s * 0.32
  const xs = [s * 0.30, s * 0.50, s * 0.70]
  const colors = [C.ok, C.waiting, C.busy]
  for (let i = 0; i < 3; i++) {
    const cx = dotCx, cy = xs[i]
    const d = Math.hypot(x - cx, y - cy)
    if (d <= dotR) {
      const [r,g,b] = colors[i]
      // soft glow halo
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
  // (Letters rendered in a second pass by paintIcon after pixels are initialized.)
  return [R, G, B, A]
}

// Tiny 5x7 bitmap font for "C" and "M" only — that's all we need.
const FONT = {
  C: [
    '01110',
    '10001',
    '10000',
    '10000',
    '10000',
    '10001',
    '01110',
  ],
  M: [
    '10001',
    '11011',
    '10101',
    '10001',
    '10001',
    '10001',
    '10001',
  ],
}

function drawGlyph(png, ch, x0, y0, w, h) {
  const g = FONT[ch]
  if (!g) return
  // h and w are pixel sizes; FONT bitmap is 5x7 columns.
  const cx0 = x0, cy0 = y0
  const colW = Math.max(1, Math.round(w / 5))
  const rowH = Math.max(1, Math.round(h / 7))
  // (color comes from C.text constant below)
  for (let row = 0; row < 7; row++) {
    const line = g[row]
    for (let col = 0; col < 5; col++) {
      if (line[col] !== '1') continue
      // fill a colW x rowH block
      for (let dy = 0; dy < rowH; dy++) {
        for (let dx = 0; dx < colW; dx++) {
          const px = cx0 + col * colW + dx
          const py = cy0 + row * rowH + dy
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

for (const size of [256, 128, 64, 32, 16]) {
  const png = paintIcon(size)
  const buf = PNG.sync.write(png)
  const out = join(outDir, `icon-${size}.png`)
  writeFileSync(out, buf)
  console.log('wrote', out, buf.length, 'bytes')
}

// Convenience default path that main.ts can import.
const png = paintIcon(256)
writeFileSync(join(outDir, 'icon.png'), PNG.sync.write(png))
console.log('wrote', join(outDir, 'icon.png'))
