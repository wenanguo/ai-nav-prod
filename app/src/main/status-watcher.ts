import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveSessions, type SessionEvent, type SessionView } from '../core/status-machine.js'

const DIR = join(homedir(), '.claude-manager', 'sessions')

export class StatusWatcher {
  private timer: NodeJS.Timeout | null = null

  private read(): SessionEvent[] {
    let files: string[]
    try { files = readdirSync(DIR).filter((f) => f.endsWith('.json')) } catch { return [] }
    const events: SessionEvent[] = []
    for (const f of files) {
      try { events.push(JSON.parse(readFileSync(join(DIR, f), 'utf8'))) } catch { /* skip bad file */ }
    }
    return events
  }

  start(onData: (views: SessionView[]) => void): void {
    const tick = () => onData(resolveSessions(this.read(), Date.now()))
    tick()
    this.timer = setInterval(tick, 1000)
  }

  stop(): void { if (this.timer) clearInterval(this.timer) }
}