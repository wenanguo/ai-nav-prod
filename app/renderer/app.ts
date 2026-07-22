type QuotaStatus = 'green' | 'yellow' | 'red'
interface ModelQuota {
  name: string; intervalRemainingPct: number
  intervalUsed: number; intervalTotal: number; intervalResetMs: number
}
interface SessionView {
  sessionId: string; cwd: string; name: string
  status: 'busy' | 'waiting' | 'error' | 'completed' | 'idle'; lastActivityMs: number
}
declare global {
  interface Window {
    claudeManager: {
      onQuota: (cb: (d: ModelQuota[] | { error: string }) => void) => void
      onSessions: (cb: (d: SessionView[]) => void) => void
    }
  }
}

const NAME_ZH: Record<string, string> = { general: '通用', video: '视频', image: '图像' }
const STATUS_ZH: Record<SessionView['status'], string> = {
  busy: '工作中', waiting: '等待确认', error: '出错', completed: '已完成', idle: '空闲',
}

function usedPct(remaining: number): number { return 100 - remaining }
function usedStatus(u: number): QuotaStatus { return u <= 49 ? 'green' : u <= 80 ? 'yellow' : 'red' }
function fmtDur(ms: number): string {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`
}
function fmtUsage(u: number, t: number): string { return t === 0 ? '0/0' : `${u}/${t}` }

function renderSessions(views: SessionView[]): void {
  const el = document.getElementById('sessions')!
  document.getElementById('session-count')!.textContent = `${views.length} 个活跃`
  if (views.length === 0) {
    el.innerHTML = '<div class="empty">未检测到会话(是否已安装钩子?)</div>'
    return
  }
  el.innerHTML = views.map((v) => `
    <div class="session s-${v.status}">
      <div class="stripe"></div>
      <div class="s-info">
        <div class="s-name">${v.name}</div>
        <div class="s-cwd">${v.cwd}</div>
      </div>
      <span class="badge b-${v.status}"><span class="dot"></span>${STATUS_ZH[v.status]}</span>
      <div class="s-idle-time"><span class="label">活动</span>${fmtDur(v.lastActivityMs)}前</div>
    </div>`).join('')
}

function renderQuota(data: ModelQuota[] | { error: string }): void {
  const el = document.getElementById('quota')!
  if (!Array.isArray(data)) {
    el.innerHTML = `<div class="empty">⚠ 数据过期 / 获取失败</div>`
    return
  }
  el.innerHTML = data.map((q) => {
    const u = usedPct(q.intervalRemainingPct), st = usedStatus(u)
    const fill = st === 'green' ? 'f-green' : st === 'yellow' ? 'f-yellow' : 'f-red'
    const pc = st === 'green' ? 'p-green' : st === 'yellow' ? 'p-yellow' : 'p-red'
    return `
    <div class="qrow">
      <div class="q-model">${NAME_ZH[q.name] ?? q.name}<span class="sub">${q.name}</span></div>
      <div class="bar-wrap">
        <div class="bar"><div class="bar-fill ${fill}" style="width:${u}%"></div></div>
        <span class="bar-pct ${pc}">已用 ${u}%</span>
      </div>
      <div class="q-usage"><span class="label">区间用量</span>${fmtUsage(q.intervalUsed, q.intervalTotal)}</div>
      <div class="q-reset"><span class="label">重置</span><span class="val">${fmtDur(q.intervalResetMs)}</span></div>
    </div>`
  }).join('')
  document.getElementById('updated-at')!.textContent = new Date().toLocaleTimeString()
}

window.claudeManager.onSessions(renderSessions)
window.claudeManager.onQuota(renderQuota)

export {}
