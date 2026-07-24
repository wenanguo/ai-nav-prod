// app/src/main/mini-window.ts
import { BrowserWindow, type Rectangle } from 'electron'
import {
  readWindowState,
  writeWindowState,
  isOnAnyDisplay,
  centerOnPrimary,
  type DisplayLike,
  type WindowState,
} from './multi-window-state.js'

import {
  computeHiddenBounds,
  restoreBounds,
  snapSide,
} from './mini-window-geometry.js'

const ANIMATION_MS = 300

export interface MiniWindowDeps {
  preloadPath: string
  statePath: string
  rendererIndexPath: string
  iconPath: string
  displays: DisplayLike[]
  fs: { readFileSync(p: string): string; writeFileSync(p: string, s: string): void; existsSync(p: string): boolean }
  screenApi: { getCursorScreenPoint(): { x: number; y: number } }
  setQuitting: (v: boolean) => void
  isQuitting: () => boolean
}

export class MiniWindow {
  readonly win: BrowserWindow
  private hiddenSide: 'left' | 'right' | null = null
  private displays: DisplayLike[]
  private statePath: string
  private fs: MiniWindowDeps['fs']
  private screenApi: MiniWindowDeps['screenApi']
  private setQuitting: (v: boolean) => void
  private isQuitting: () => boolean
  private mouseInterval: NodeJS.Timeout | null = null

  constructor(deps: MiniWindowDeps) {
    this.displays = deps.displays
    this.statePath = deps.statePath
    this.fs = deps.fs
    this.screenApi = deps.screenApi
    this.setQuitting = deps.setQuitting
    this.isQuitting = deps.isQuitting

    const saved = readWindowState(this.statePath, this.fs)
    let bounds: Rectangle = { x: 100, y: 100, width: 180, height: 56 }
    if (saved && isOnAnyDisplay(saved, this.displays)) {
      bounds = { x: saved.x, y: saved.y, width: 180, height: 56 }
    } else {
      const primary = this.displays[0] ?? { bounds: { x: 0, y: 0, width: 1920, height: 1080 } }
      const c = centerOnPrimary(primary, 180, 56)
      bounds = { x: c.x, y: c.y, width: 180, height: 56 }
    }

    this.win = new BrowserWindow({
      x: bounds.x, y: bounds.y, width: 180, height: 56,
      icon: deps.iconPath,
      frame: false, alwaysOnTop: true, skipTaskbar: true, focusable: false,
      resizable: false, minimizable: false, maximizable: false,
      hasShadow: false, transparent: false, show: false,
      webPreferences: {
        preload: deps.preloadPath,
        contextIsolation: true, nodeIntegration: false,
      },
    })
    this.win.loadFile(deps.rendererIndexPath)

    this.win.on('close', (e) => {
      if (this.isQuitting()) return
      e.preventDefault()
      this.hide()
    })

  }

  // Quit marker is supplied by main.ts; we provide a hook for [×].
  forceQuit() { this.setQuitting(true); /* main.ts will then app.quit() */ }

  show(): void {
    if (this.hiddenSide) this.restoreFromHidden()
    this.win.show()
  }
  hide(): void {
    this.win.hide()
  }
  isVisible(): boolean {
    return this.win.isVisible()
  }

  moveBy(dx: number, dy: number): void {
    if (this.hiddenSide) this.restoreFromHidden()
    // Apply incrementally to the *current* bounds each frame, never rely on a
    // remembered start point — that started stale when setPosition's effect
    // lagged or when an animation ticked concurrently.
    const b = this.win.getBounds()
    this.win.setPosition(b.x + dx, b.y + dy)
  }

  onDragStart(): void {
    if (this.hiddenSide) this.restoreFromHidden()
  }

  onMouseUp(): void {
    this.persistBounds()
    this.maybeSnap()
  }

  private maybeSnap(): void {
    const side = snapSide(this.win.getBounds(), this.displays)
    if (side) this.startHideAnimation(side)
  }

  startHideAnimation(side: 'left' | 'right'): void {
    this.hiddenSide = side
    this.startCursorWatcher()
    const target = computeHiddenBounds(this.win.getBounds(), side)
    const start = this.win.getBounds()
    const startedAt = Date.now()
    const tick = () => {
      const t = Math.min(1, (Date.now() - startedAt) / ANIMATION_MS)
      const x = Math.round(start.x + (target.x - start.x) * t)
      const y = Math.round(start.y + (target.y - start.y) * t)
      this.win.setBounds({ x, y, width: target.width, height: target.height })
      if (t < 1) setTimeout(tick, 16)
      else {
        this.win.setIgnoreMouseEvents(true, { forward: true })
      }
    }
    tick()
  }

  private restoreFromHidden(): void {
    if (!this.hiddenSide) return
    const target = restoreBounds(this.win.getBounds(), this.hiddenSide)
    this.win.setBounds(target)
    this.win.setIgnoreMouseEvents(false)
    this.hiddenSide = null
    this.stopCursorWatcher()
  }

  private startCursorWatcher(): void {
    if (!this.mouseInterval) this.mouseInterval = setInterval(() => this.pollCursor(), 150)
  }

  private stopCursorWatcher(): void {
    if (this.mouseInterval) clearInterval(this.mouseInterval)
    this.mouseInterval = null
  }

  private pollCursor(): void {
    if (!this.hiddenSide) return
    const c = this.screenApi.getCursorScreenPoint()
    const b = this.win.getBounds()
    // The hidden bar is at HIDDEN_THICKNESS px wide. Accept cursor within ~24px on the matching edge.
    const nearEdge = this.hiddenSide === 'left'
      ? c.x >= b.x - 20 && c.x <= b.x + b.width + 20
      : c.x <= b.x + b.width + 20 && c.x >= b.x - 20
    if (nearEdge) this.restoreFromHidden()
  }

  private persistBounds(): void {
    const b = this.win.getBounds()
    const state: WindowState = { x: b.x, y: b.y, width: 180, height: 56, hiddenSide: this.hiddenSide ?? undefined }
    writeWindowState(this.statePath, this.fs, state)
  }

  dispose(): void {
    this.stopCursorWatcher()
  }
}
