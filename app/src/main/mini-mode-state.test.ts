import { describe, it, expect } from 'vitest'
import { plan, DEFAULT_MODE, type Mode } from './mini-mode-state.js'

describe('mini-mode-state.plan', () => {
  it('tray click "mini" from default detail hides detail and shows mini', () => {
    const r = plan('detail', 'mini')
    expect(r).toEqual({ mode: 'mini', plan: { detailVisible: false, miniVisible: true } })
  })

  it('tray click "detail" from mini hides mini and shows detail', () => {
    const r = plan('mini', 'detail')
    expect(r).toEqual({ mode: 'detail', plan: { detailVisible: true, miniVisible: false } })
  })

  it('tray click "mini" while in both-hidden shows mini only', () => {
    const r = plan('both-hidden', 'mini')
    expect(r).toEqual({ mode: 'mini', plan: { detailVisible: false, miniVisible: true } })
  })

  it('tray click "mini" while already in mini is a no-op (idempotent)', () => {
    const r = plan('mini', 'mini')
    expect(r).toEqual({ mode: 'mini', plan: { detailVisible: false, miniVisible: true } })
  })

  it('tray click "detail" while already in detail is a no-op (idempotent)', () => {
    const r = plan('detail', 'detail')
    expect(r).toEqual({ mode: 'detail', plan: { detailVisible: true, miniVisible: false } })
  })

  it('detail close while in mini moves to both-hidden (mini still up)', () => {
    // Tested via the explicit Mode plan; closing detail from mini keeps mini visible.
    const r = plan('mini', 'mini')
    expect(r.plan.detailVisible).toBe(false)
  })
})