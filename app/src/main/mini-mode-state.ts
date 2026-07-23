export type Mode = 'detail' | 'mini' | 'both-hidden' | 'both-visible'
export const DEFAULT_MODE: Mode = 'detail'

export interface ModePlan {
  detailVisible: boolean
  miniVisible: boolean
}

export function computeModeFromPlan(plan: ModePlan): Mode {
  if (plan.detailVisible && plan.miniVisible) return 'both-visible'
  if (plan.detailVisible) return 'detail'
  if (plan.miniVisible) return 'mini'
  return 'both-hidden'
}

export function plan(
  prev: Mode,
  target: 'detail' | 'mini',
): { mode: Mode; plan: ModePlan } {
  if (target === 'detail') {
    return {
      mode: prev === 'both-hidden' ? 'detail' : prev === 'both-visible' ? 'both-visible' : 'detail',
      plan: { detailVisible: true, miniVisible: prev === 'both-visible' },
    }
  }
  // target === 'mini'
  return {
    mode: prev === 'both-hidden' ? 'mini' : prev === 'both-visible' ? 'both-visible' : 'mini',
    plan: { detailVisible: prev === 'both-visible', miniVisible: true },
  }
}