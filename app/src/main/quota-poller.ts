import { execFile } from 'node:child_process'
import { parseQuota, type ModelQuota } from '../core/quota.js'

const MMX_ARGS = ['quota', 'show', '--output', 'json']

export class QuotaPoller {
  private timer: NodeJS.Timeout | null = null
  private lastGood: ModelQuota[] | null = null

  start(onData: (q: ModelQuota[] | { error: string; lastGood: ModelQuota[] | null }) => void): void {
    const tick = () => {
      const exe = process.platform === 'win32' ? 'mmx.cmd' : 'mmx'
      execFile(exe, MMX_ARGS, { timeout: 60000, shell: process.platform === 'win32' }, (err, stdout) => {
        if (err) { onData({ error: String(err), lastGood: this.lastGood }); return }
        try {
          const q = parseQuota(JSON.parse(stdout))
          this.lastGood = q
          onData(q)
        } catch (e) {
          onData({ error: String(e), lastGood: this.lastGood })
        }
      })
    }
    tick()
    this.timer = setInterval(tick, 60000)
  }

  stop(): void { if (this.timer) clearInterval(this.timer) }
}