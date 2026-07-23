import { describe, expect, it } from 'vitest'
import { computeModeFromPlan, plan } from './mini-mode-state.js'

describe('switchMode mapping', () => {
  it('maps detail-only plan to detail mode', () => {
    expect(computeModeFromPlan({ detailVisible: true, miniVisible: false })).toBe('detail')
  })

  it('maps mini-only plan to mini mode', () => {
    expect(computeModeFromPlan({ detailVisible: false, miniVisible: true })).toBe('mini')
  })

  it('maps both visible plan to both-visible mode', () => {
    expect(computeModeFromPlan({ detailVisible: true, miniVisible: true })).toBe('both-visible')
  })

  it('maps hidden-everything plan to both-hidden mode', () => {
    expect(computeModeFromPlan({ detailVisible: false, miniVisible: false })).toBe('both-hidden')
  })

  it('keeps computeModeFromPlan in sync with the plan() helper for detail target', () => {
    const { plan: p } = plan('both-hidden', 'detail')
    expect(computeModeFromPlan(p)).toBe('detail')
  })
})
