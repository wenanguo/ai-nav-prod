import { it, expect } from 'vitest'
import { snapshot, diffAlerts, type AlertSnapshot } from './alerts'
import type { SessionView } from './status-machine'
import type { ModelQuota } from './quota'

const view = (id: string, status: SessionView['status']): SessionView => ({
  sessionId: id, cwd: '', name: id, status, lastActivityMs: 0,
})
const quota = (name: string, remaining: number): ModelQuota => ({
  name, intervalRemainingPct: remaining, intervalUsed: 0, intervalTotal: 0, intervalResetMs: 0,
})

it('snapshot extracts waiting ids and red models', () => {
  const s = snapshot(
    [view('a', 'waiting'), view('b', 'busy')],
    [quota('video', 5), quota('general', 60)], // video 已用95->red, general 已用40->green
  )
  expect(s.waitingSessionIds).toEqual(['a'])
  expect(s.redModels).toEqual(['video'])
})

it('first round (prev null) emits nothing', () => {
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: ['video'] }
  expect(diffAlerts(null, next, [view('a', 'waiting')], [quota('video', 5)])).toEqual([])
})

it('new waiting session emits waiting alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  const alerts = diffAlerts(prev, next, [view('a', 'waiting')], [])
  expect(alerts).toHaveLength(1)
  expect(alerts[0].kind).toBe('waiting')
  expect(alerts[0].body).toContain('a')
})

it('already-waiting session does not re-alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  expect(diffAlerts(prev, next, [view('a', 'waiting')], [])).toEqual([])
})

it('new red model emits quota alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: [], redModels: ['video'] }
  const alerts = diffAlerts(prev, next, [], [quota('video', 5)])
  expect(alerts).toHaveLength(1)
  expect(alerts[0].kind).toBe('quota')
  expect(alerts[0].body).toContain('video')
})