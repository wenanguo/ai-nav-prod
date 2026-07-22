import type { SessionView } from './status-machine.js'
import { type ModelQuota, usedPct, usedStatus } from './quota.js'

export interface Alert {
  kind: 'waiting' | 'quota'
  title: string
  body: string
}

export interface AlertSnapshot {
  waitingSessionIds: string[]
  redModels: string[]
}

export function snapshot(views: SessionView[], quotas: ModelQuota[]): AlertSnapshot {
  return {
    waitingSessionIds: views
      .filter((v) => v.status === 'waiting' && v.isPersistentWaiting === true)
      .map((v) => v.sessionId),
    redModels: quotas.filter((q) => usedStatus(usedPct(q.intervalRemainingPct)) === 'red').map((q) => q.name),
  }
}

export function diffAlerts(
  prev: AlertSnapshot | null,
  next: AlertSnapshot,
  views: SessionView[],
  quotas: ModelQuota[],
): Alert[] {
  if (prev === null) return []
  const alerts: Alert[] = []

  for (const id of next.waitingSessionIds) {
    if (!prev.waitingSessionIds.includes(id)) {
      const v = views.find((x) => x.sessionId === id)
      alerts.push({
        kind: 'waiting',
        title: 'Claude 等待确认',
        body: `${v?.name ?? id} 正在等待你的确认`,
      })
    }
  }

  for (const name of next.redModels) {
    if (!prev.redModels.includes(name)) {
      const q = quotas.find((x) => x.name === name)
      const pct = q ? usedPct(q.intervalRemainingPct) : 0
      alerts.push({
        kind: 'quota',
        title: 'Token 即将用尽',
        body: `${name} 已用 ${pct}%`,
      })
    }
  }

  return alerts
}