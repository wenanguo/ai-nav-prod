export type SessionState = 'busy' | 'waiting-persistent' | 'waiting-buffered' | 'completed'
export type DisplayStatus = 'busy' | 'waiting' | 'error' | 'completed' | 'idle'

export interface SessionEvent {
  sessionId: string
  cwd: string
  name: string
  state: SessionState | 'error'
  timestamp: number
}

export interface SessionView {
  sessionId: string
  cwd: string
  name: string
  status: DisplayStatus
  lastActivityMs: number
  isPersistentWaiting?: boolean
}

export const BUFFER_MS = 3000
export const STALE_MS = 300000
export const COMPLETED_TTL_MS = 10000

const PRIORITY: Record<DisplayStatus, number> = {
  error: 0, waiting: 1, busy: 2, completed: 3, idle: 4,
}

function latestPerSession(events: SessionEvent[]): SessionEvent[] {
  const map = new Map<string, SessionEvent>()
  for (const e of events) {
    const prev = map.get(e.sessionId)
    if (!prev || e.timestamp >= prev.timestamp) map.set(e.sessionId, e)
  }
  return [...map.values()]
}

export function resolveSessions(events: SessionEvent[], now: number): SessionView[] {
  const out: SessionView[] = []
  for (const e of latestPerSession(events)) {
    const age = now - e.timestamp
    // waiting-persistent 永不超时,豁免 stale 丢弃;其余状态 >STALE_MS 丢弃
    if (e.state !== 'waiting-persistent' && age > STALE_MS) continue

    let status: DisplayStatus
    switch (e.state) {
      case 'busy': status = 'busy'; break
      case 'error': status = 'error'; break
      case 'waiting-persistent': status = 'waiting'; break
      case 'waiting-buffered': status = age >= BUFFER_MS ? 'idle' : 'waiting'; break
      case 'completed':
        if (age > COMPLETED_TTL_MS) continue
        status = 'completed'; break
      default: status = 'idle'
    }
    out.push({
      sessionId: e.sessionId,
      cwd: e.cwd,
      name: e.name,
      status,
      lastActivityMs: age,
      isPersistentWaiting: e.state === 'waiting-persistent' ? true : undefined,
    })
  }
  return out
}

export function mergeGlobalStatus(views: SessionView[]): DisplayStatus {
  if (views.length === 0) return 'idle'
  return views.reduce<DisplayStatus>(
    (best, v) => (PRIORITY[v.status] < PRIORITY[best] ? v.status : best),
    'idle',
  )
}

export function sortByPriority(views: SessionView[]): SessionView[] {
  return [...views].sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status])
}
