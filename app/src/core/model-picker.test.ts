import { describe, it, expect } from 'vitest'
import { pickMostUrgent } from './model-picker.js'

describe('pickMostUrgent', () => {
  it('returns null for empty array', () => {
    expect(pickMostUrgent([])).toBeNull()
  })

  it('returns the only element for single-element array', () => {
    const only = { name: 'general', intervalRemainingPct: 42 }
    expect(pickMostUrgent([only])).toBe(only)
  })

  it('returns the entry with smallest intervalRemainingPct', () => {
    const a = { name: 'general', intervalRemainingPct: 80 }
    const b = { name: 'video', intervalRemainingPct: 20 }
    const c = { name: 'audio', intervalRemainingPct: 50 }
    expect(pickMostUrgent([a, b, c])).toBe(b)
  })

  it('returns the first entry when ties on intervalRemainingPct', () => {
    const a = { name: 'general', intervalRemainingPct: 20 }
    const b = { name: 'video', intervalRemainingPct: 20 }
    expect(pickMostUrgent([a, b])).toBe(a)
  })
})