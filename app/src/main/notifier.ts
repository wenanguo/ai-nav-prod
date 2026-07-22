import { Notification } from 'electron'
import { snapshot, diffAlerts, type AlertSnapshot } from '../core/alerts.js'
import type { SessionView } from '../core/status-machine.js'
import type { ModelQuota } from '../core/quota.js'

export class Notifier {
  private prev: AlertSnapshot | null = null

  push(views: SessionView[], quotas: ModelQuota[]): void {
    const next = snapshot(views, quotas)
    for (const a of diffAlerts(this.prev, next, views, quotas)) {
      new Notification({ title: a.title, body: a.body }).show()
    }
    this.prev = next
  }
}