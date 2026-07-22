import { it, expect } from 'vitest'
import {
  resolveSessions, mergeGlobalStatus, sortByPriority,
  BUFFER_MS, STALE_MS, COMPLETED_TTL_MS,
  type SessionEvent,
} from './status-machine'

const ev = (over: Partial<SessionEvent>): SessionEvent => ({
  sessionId: 's1', cwd: 'C:\\p', name: 'sess', state: 'busy', timestamp: 1000, ...over,
})

it('constants', () => {
  expect(BUFFER_MS).toBe(3000)
  expect(STALE_MS).toBe(300000)
  expect(COMPLETED_TTL_MS).toBe(10000)
})

it('busy stays busy', () => {
  const v = resolveSessions([ev({ state: 'busy', timestamp: 1000 })], 1500)
  expect(v[0].status).toBe('busy')
})

it('waiting-buffered within 3s shows waiting', () => {
  const v = resolveSessions([ev({ state: 'waiting-buffered', timestamp: 1000 })], 1000 + 2000)
  expect(v[0].status).toBe('waiting')
})

it('waiting-buffered after 3s becomes idle', () => {
  const v = resolveSessions([ev({ state: 'waiting-buffered', timestamp: 1000 })], 1000 + BUFFER_MS)
  expect(v[0].status).toBe('idle')
})

it('waiting-persistent never times out', () => {
  const v = resolveSessions([ev({ state: 'waiting-persistent', timestamp: 1000 })], 1000 + 999999)
  expect(v[0].status).toBe('waiting')
})

it('waiting-persistent view is marked isPersistentWaiting', () => {
  const v = resolveSessions([ev({ state: 'waiting-persistent', timestamp: 1000 })], 2000)
  expect(v[0].isPersistentWaiting).toBe(true)
})

it('waiting-buffered within 3s is NOT marked isPersistentWaiting', () => {
  const v = resolveSessions([ev({ state: 'waiting-buffered', timestamp: 1000 })], 1000 + 2000)
  expect(v[0].status).toBe('waiting')
  expect(v[0].isPersistentWaiting).not.toBe(true)
})

it('busy view is not marked isPersistentWaiting', () => {
  const v = resolveSessions([ev({ state: 'busy', timestamp: 1000 })], 1500)
  expect(v[0].isPersistentWaiting).not.toBe(true)
})

it('error maps to error', () => {
  const v = resolveSessions([ev({ state: 'error', timestamp: 1000 })], 1500)
  expect(v[0].status).toBe('error')
})

it('completed within TTL shows completed, after TTL dropped', () => {
  const within = resolveSessions([ev({ state: 'completed', timestamp: 1000 })], 1000 + 5000)
  expect(within[0].status).toBe('completed')
  const after = resolveSessions([ev({ state: 'completed', timestamp: 1000 })], 1000 + COMPLETED_TTL_MS + 1)
  expect(after).toHaveLength(0)
})

it('stale session (>5min no activity) dropped', () => {
  const v = resolveSessions([ev({ state: 'busy', timestamp: 1000 })], 1000 + STALE_MS + 1)
  expect(v).toHaveLength(0)
})

it('latest event per session wins', () => {
  const v = resolveSessions([
    ev({ sessionId: 's1', state: 'busy', timestamp: 1000 }),
    ev({ sessionId: 's1', state: 'waiting-persistent', timestamp: 2000 }),
  ], 2500)
  expect(v).toHaveLength(1)
  expect(v[0].status).toBe('waiting')
})

it('mergeGlobalStatus priority', () => {
  expect(mergeGlobalStatus([])).toBe('idle')
  expect(mergeGlobalStatus([
    { sessionId: 'a', cwd: '', name: '', status: 'busy', lastActivityMs: 0 },
    { sessionId: 'b', cwd: '', name: '', status: 'waiting', lastActivityMs: 0 },
  ])).toBe('waiting')
  expect(mergeGlobalStatus([
    { sessionId: 'a', cwd: '', name: '', status: 'waiting', lastActivityMs: 0 },
    { sessionId: 'b', cwd: '', name: '', status: 'error', lastActivityMs: 0 },
  ])).toBe('error')
})

it('sortByPriority puts error/waiting first', () => {
  const sorted = sortByPriority([
    { sessionId: 'a', cwd: '', name: '', status: 'busy', lastActivityMs: 0 },
    { sessionId: 'b', cwd: '', name: '', status: 'waiting', lastActivityMs: 0 },
    { sessionId: 'c', cwd: '', name: '', status: 'error', lastActivityMs: 0 },
  ])
  expect(sorted.map((s) => s.status)).toEqual(['error', 'waiting', 'busy'])
})
