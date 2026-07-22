import { it, expect } from 'vitest'
import { snapshot, diffAlerts, type AlertSnapshot } from './alerts'
import type { SessionView } from './status-machine'
import type { ModelQuota } from './quota'

const view = (id: string, status: SessionView['status'], isPersistentWaiting?: boolean): SessionView => ({
  sessionId: id, cwd: '', name: id, status, lastActivityMs: 0,
  ...(isPersistentWaiting ? { isPersistentWaiting: true } : {}),
})
const quota = (name: string, remaining: number): ModelQuota => ({
  name, intervalRemainingPct: remaining, intervalUsed: 0, intervalTotal: 0, intervalResetMs: 0,
})

it('snapshot extracts waiting ids and red models', () => {
  const s = snapshot(
    [view('a', 'waiting', true), view('b', 'busy')],
    [quota('video', 5), quota('general', 60)], // video 已用95->red, general 已用40->green
  )
  expect(s.waitingSessionIds).toEqual(['a'])
  expect(s.redModels).toEqual(['video'])
})

it('snapshot ignores non-persistent waiting views (waiting-buffered style)', () => {
  // 'a' is waiting but NOT persistent (e.g. waiting-buffered still in 3s window)
  // 'b' is persistent waiting
  const s = snapshot(
    [view('a', 'waiting'), view('b', 'waiting', true)],
    [],
  )
  expect(s.waitingSessionIds).toEqual(['b'])
})

it('first round (prev null) emits nothing', () => {
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: ['video'] }
  expect(diffAlerts(null, next, [view('a', 'waiting', true)], [quota('video', 5)])).toEqual([])
})

it('new waiting session emits waiting alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  const alerts = diffAlerts(prev, next, [view('a', 'waiting', true)], [])
  expect(alerts).toHaveLength(1)
  expect(alerts[0].kind).toBe('waiting')
  expect(alerts[0].body).toContain('a')
})

it('already-waiting session does not re-alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  expect(diffAlerts(prev, next, [view('a', 'waiting', true)], [])).toEqual([])
})

it('non-persistent waiting view does not trigger waiting alert', () => {
  // simulate waiting-buffered: status='waiting' but isPersistentWaiting not set
  const prev: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const alerts = diffAlerts(prev, next, [view('a', 'waiting')], [])
  expect(alerts).toEqual([])
})

it('new red model emits quota alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: [], redModels: ['video'] }
  const alerts = diffAlerts(prev, next, [], [quota('video', 5)])
  expect(alerts).toHaveLength(1)
  expect(alerts[0].kind).toBe('quota')
  expect(alerts[0].body).toContain('video')
})