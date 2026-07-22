export type QuotaStatus = 'green' | 'yellow' | 'red'

export interface ModelQuota {
  name: string
  intervalRemainingPct: number
  intervalUsed: number
  intervalTotal: number
  intervalResetMs: number
}

export const USED_YELLOW_THRESHOLD = 50
export const USED_RED_THRESHOLD = 80

export function usedPct(remainingPct: number): number {
  return 100 - remainingPct
}

export function usedStatus(used: number): QuotaStatus {
  if (used <= USED_YELLOW_THRESHOLD - 1) return 'green'
  if (used <= USED_RED_THRESHOLD) return 'yellow'
  return 'red'
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

export function formatUsage(used: number, total: number): string {
  if (total === 0) return '0/0'
  return `${used}/${total}`
}

export function parseQuota(raw: unknown): ModelQuota[] {
  const obj = raw as any
  if (!obj || obj.base_resp?.status_code !== 0) {
    throw new Error(`mmx status_code=${obj?.base_resp?.status_code}`)
  }
  if (!Array.isArray(obj.model_remains)) {
    throw new Error("response missing 'model_remains'")
  }
  return obj.model_remains.map((m: any) => ({
    name: m.model_name,
    intervalRemainingPct: m.current_interval_remaining_percent,
    intervalUsed: m.current_interval_usage_count,
    intervalTotal: m.current_interval_total_count,
    intervalResetMs: m.remains_time,
  }))
}