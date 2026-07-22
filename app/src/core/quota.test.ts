import { describe, it, expect } from 'vitest'
import {
  usedPct, usedStatus, formatDuration, formatUsage, parseQuota,
  USED_YELLOW_THRESHOLD, USED_RED_THRESHOLD,
} from './quota'

const SAMPLE = {
  model_remains: [
    {
      remains_time: 2700000,
      current_interval_total_count: 0,
      current_interval_usage_count: 0,
      model_name: 'general',
      current_interval_remaining_percent: 74,
    },
    {
      remains_time: 35100000,
      current_interval_total_count: 21,
      current_interval_usage_count: 14,
      model_name: 'video',
      current_interval_remaining_percent: 33,
    },
  ],
  base_resp: { status_code: 0, status_msg: 'success' },
}

it('thresholds', () => {
  expect(USED_YELLOW_THRESHOLD).toBe(50)
  expect(USED_RED_THRESHOLD).toBe(80)
})

it('usedPct = 100 - remaining', () => {
  expect(usedPct(74)).toBe(26)
  expect(usedPct(100)).toBe(0)
})

it('usedStatus green below 50', () => {
  expect(usedStatus(0)).toBe('green')
  expect(usedStatus(49)).toBe('green')
})

it('usedStatus yellow 50..80 inclusive', () => {
  expect(usedStatus(50)).toBe('yellow')
  expect(usedStatus(80)).toBe('yellow')
})

it('usedStatus red above 80', () => {
  expect(usedStatus(81)).toBe('red')
  expect(usedStatus(100)).toBe('red')
})

it('formatDuration', () => {
  expect(formatDuration((3 * 3600 + 5 * 60) * 1000)).toBe('3h 5m')
  expect(formatDuration((5 * 86400 + 2 * 3600) * 1000)).toBe('5d 2h')
  expect(formatDuration(45 * 60 * 1000)).toBe('45m')
  expect(formatDuration(0)).toBe('0m')
})

it('formatUsage zero total', () => {
  expect(formatUsage(0, 0)).toBe('0/0')
  expect(formatUsage(14, 21)).toBe('14/21')
})

it('parseQuota maps fields', () => {
  const q = parseQuota(SAMPLE)
  expect(q.map((m) => m.name)).toEqual(['general', 'video'])
  expect(q[0].intervalRemainingPct).toBe(74)
  expect(q[0].intervalResetMs).toBe(2700000)
  expect(q[1].intervalUsed).toBe(14)
  expect(q[1].intervalTotal).toBe(21)
})

it('parseQuota throws on bad status_code', () => {
  expect(() => parseQuota({ model_remains: [], base_resp: { status_code: 1 } })).toThrow()
})

it('parseQuota throws on missing model_remains', () => {
  expect(() => parseQuota({ base_resp: { status_code: 0 } })).toThrow()
})