export interface ModelQuotaRef {
  name: string
  intervalRemainingPct: number
  intervalUsed?: number
  intervalTotal?: number
  intervalResetMs?: number
}

export function pickMostUrgent(quotas: ModelQuotaRef[]): ModelQuotaRef | null {
  if (!quotas.length) return null
  return quotas.reduce((a, b) =>
    a.intervalRemainingPct <= b.intervalRemainingPct ? a : b
  )
}