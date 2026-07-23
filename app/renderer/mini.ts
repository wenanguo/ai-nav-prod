// app/renderer/mini.ts
import { pickMostUrgent } from '../src/core/model-picker.js'

type Status = 'idle' | 'busy' | 'waiting' | 'error'

const NAME_ZH: Record<string, string> = { general: '通用', video: '视频', image: '图像' }
const STATE_ZH: Record<Status, string> = { idle: '空闲', busy: '工作中', waiting: '等待', error: '出错' }

function setLight(on: Status) {
  const ids = ['g', 'y', 'r'] as const
  const map: Record<Status, 'g' | 'y' | 'r' | null> = {
    idle: 'g', busy: 'r', waiting: 'y', error: 'r',
  }
  const active = map[on]
  for (const k of ids) {
    const el = document.getElementById('L-' + k)
    if (!el) continue
    el.classList.toggle('on', k === active)
  }
  document.getElementById('t-status')!.textContent = STATE_ZH[on] ?? on
  document.getElementById('t-dot')!.style.background =
    on === 'busy' || on === 'error' ? '#f85149' :
    on === 'waiting' ? '#d29922' :
    on === 'idle' ? '#3fb950' : '#484f58'
}

function setCount(n: number) {
  document.getElementById('t-count')!.textContent = String(n) + (n ? '会话' : '')
}

function usedPct(remaining: number) { return Math.max(0, Math.min(100, 100 - remaining)) }

function usedStatus(u: number): 'green' | 'yellow' | 'red' {
  return u <= 49 ? 'green' : u <= 80 ? 'yellow' : 'red'
}

function renderQuota(data: unknown) {
  const fill = document.getElementById('q-fill')!
  const nameEl = document.getElementById('q-name')!
  const pctEl = document.getElementById('q-pct')!
  const resetEl = document.getElementById('q-reset')!
  const formatReset = (ms: number | undefined) => {
    if (!(ms && ms > 0)) return '—'
    const s = Math.floor(ms / 1000)
    if (s >= 3600) { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return h + 'h ' + m + 'm' }
    if (s >= 60) return Math.floor(s / 60) + 'm'
    return s + 's'
  }
  if (!Array.isArray(data) || data.length === 0) {
    fill.style.width = '0%'; nameEl.textContent = '—'; pctEl.textContent = '—%'; pctEl.className = 'pct'; resetEl.textContent = '—'; return
  }
  const urgent = pickMostUrgent(data as { name: string; intervalRemainingPct: number; intervalResetMs: number }[])
  if (!urgent) { fill.style.width = '0%'; nameEl.textContent = '—'; pctEl.textContent = '—%'; pctEl.className = 'pct'; resetEl.textContent = '—'; return }
  const p = usedPct(urgent.intervalRemainingPct)
  const st = usedStatus(p)
  fill.className = 'fill f-' + st
  nameEl.textContent = NAME_ZH[urgent.name] ?? urgent.name
  pctEl.textContent = p + '%'
  pctEl.className = 'pct f-' + st
  resetEl.textContent = formatReset(urgent.intervalResetMs)
  fill.style.width = p + '%'
}

// The `claudeManager` global is declared in renderer/app.ts (narrow type);
// mini uses the wider preload surface via a local `any` alias to avoid a
// conflicting `declare global` augmentation in the same TS program.
const cm = (window as any).claudeManager

// Subscribe IPC
cm.onSessions((views: { status: Status }[]) => {
  const merged = (window as any).mergeGlobalStatus
    ? (window as any).mergeGlobalStatus(views)
    : computeGlobal(views)
  setLight(merged as Status)
  setCount(views.length)
})
cm.onQuota(renderQuota)

// Buttons
document.getElementById('b-hide')!.addEventListener('click', () => cm.hideMini())
document.getElementById('b-detail')!.addEventListener('click', () => cm.switchToDetail())
document.getElementById('b-quit')!.addEventListener('click', () => cm.quit())

// Drag — mousedown on non-control surfaces; bubble dx/dy up to main via IPC.
// Use screenX/screenY (not clientX), because we setPosition on the main
// process: as soon as the window moves, the cursor is no longer "inside"
// the window from clientX's frame, and the deltas become discontinuous.
// screenX/Y remain anchored to the physical screen, so dx/dy track the
// real cursor motion regardless of how the window was repositioned.
let dragging = false
let lastX = 0, lastY = 0
document.addEventListener('mousedown', (e) => {
  const tgt = e.target as HTMLElement
  if (tgt.closest('.ctrl')) return
  dragging = true
  lastX = e.screenX; lastY = e.screenY
  cm.dragStart()
})
document.addEventListener('mousemove', (e) => {
  if (!dragging) return
  const dx = e.screenX - lastX, dy = e.screenY - lastY
  lastX = e.screenX; lastY = e.screenY
  cm.moveWindow(dx, dy)
})
document.addEventListener('mouseup', () => {
  if (!dragging) return
  dragging = false
  cm.dragEnd()
})

function computeGlobal(views: { status: Status }[]): Status {
  if (!views.length) return 'idle'
  const order: Status[] = ['error', 'waiting', 'busy', 'idle']
  for (const s of order) if (views.some(v => v.status === s)) return s
  return 'idle'
}
