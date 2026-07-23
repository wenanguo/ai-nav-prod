// app/src/main/multi-window-state.ts

export interface WindowState {
  x: number
  y: number
  width: number
  height: number
  hiddenSide?: 'left' | 'right'
}

export interface DisplayLike {
  bounds: { x: number; y: number; width: number; height: number }
}

export function readWindowState(
  path: string,
  fs: { readFileSync(p: string): string },
): WindowState | null {
  try {
    const raw = fs.readFileSync(path)
    const obj = JSON.parse(raw)
    if (
      typeof obj?.x !== 'number' || typeof obj?.y !== 'number' ||
      typeof obj?.width !== 'number' || typeof obj?.height !== 'number'
    ) return null
    return obj as WindowState
  } catch {
    return null
  }
}

export function writeWindowState(
  path: string,
  fs: { writeFileSync(p: string, s: string): void },
  state: WindowState,
): void {
  fs.writeFileSync(path, JSON.stringify(state))
}

export function isOnAnyDisplay(
  bounds: { x: number; y: number; width: number; height: number },
  displays: DisplayLike[],
): boolean {
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  for (const d of displays) {
    const b = d.bounds
    const containsX = cx >= b.x && cx <= b.x + b.width
    const containsY = cy >= b.y && cy <= b.y + b.height
    if (containsX && containsY) return true
  }
  return false
}

export function centerOnPrimary(
  display: DisplayLike,
  width: number,
  height: number,
): { x: number; y: number } {
  const b = display.bounds
  return { x: Math.round(b.x + (b.width - width) / 2), y: Math.round(b.y + (b.height - height) / 2) }
}
