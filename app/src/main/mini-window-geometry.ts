import type { Rectangle } from 'electron'
import type { DisplayLike } from './multi-window-state.js'

const SNAP_THRESHOLD = 10
const HIDDEN_THICKNESS = 4
const MINI_WIDTH = 180

function sideDistance(b: Rectangle, display: DisplayLike, side: 'left' | 'right'): number {
  const db = display.bounds
  return side === 'left'
    ? Math.abs(b.x - db.x)
    : Math.abs((b.x + b.width) - (db.x + db.width))
}

export function nearestSideDistance(b: Rectangle, displays: DisplayLike[]): number | null {
  let best: number | null = null
  for (const display of displays) {
    const db = display.bounds
    const overlapsY = b.y < db.y + db.height && b.y + b.height > db.y
    if (!overlapsY) continue
    const distance = Math.min(sideDistance(b, display, 'left'), sideDistance(b, display, 'right'))
    if (best === null || distance < best) best = distance
  }
  return best
}

export function snapSide(b: Rectangle, displays: DisplayLike[]): 'left' | 'right' | null {
  let best: { side: 'left' | 'right'; distance: number } | null = null
  for (const display of displays) {
    const db = display.bounds
    const overlapsY = b.y < db.y + db.height && b.y + b.height > db.y
    if (!overlapsY) continue
    for (const side of ['left', 'right'] as const) {
      const distance = sideDistance(b, display, side)
      if (!best || distance < best.distance) best = { side, distance }
    }
  }
  return best && best.distance < SNAP_THRESHOLD ? best.side : null
}

export function computeHiddenBounds(b: Rectangle, side: 'left' | 'right'): Rectangle {
  if (side === 'left') {
    return { x: b.x - (b.width - HIDDEN_THICKNESS), y: b.y, width: HIDDEN_THICKNESS, height: b.height }
  }
  return { x: b.x + (b.width - HIDDEN_THICKNESS), y: b.y, width: HIDDEN_THICKNESS, height: b.height }
}

export function restoreBounds(b: Rectangle, side: 'left' | 'right'): Rectangle {
  const x = side === 'left'
    ? b.x + (MINI_WIDTH - HIDDEN_THICKNESS)
    : b.x - (MINI_WIDTH - HIDDEN_THICKNESS)
  return { x, y: b.y, width: MINI_WIDTH, height: b.height }
}
