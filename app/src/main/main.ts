import { app, BrowserWindow, ipcMain } from 'electron'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import * as fs from 'node:fs'
import { QuotaPoller } from './quota-poller.js'
import { StatusWatcher } from './status-watcher.js'
import { AppTray } from './tray.js'
import { Notifier } from './notifier.js'
import { installHooks } from './hooks-installer.js'
import { mergeGlobalStatus } from '../core/status-machine.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
let win: BrowserWindow | null = null
let tray: AppTray | null = null
let quitting = false

function createWindow(): void {
  win = new BrowserWindow({
    width: 900, height: 700, backgroundColor: '#0a0e14',
    webPreferences: {
      preload: join(__dirname, '../preload.cjs'),
      contextIsolation: true, nodeIntegration: false,
    },
  })
  win.loadFile(join(__dirname, '../../renderer/index.html'))
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win?.hide() }
  })
}

function toggleWindow(): void {
  if (!win) return
  win.isVisible() ? win.hide() : win.show()
}

function setupHooks(): void {
  const settingsPath = join(homedir(), '.claude', 'settings.json')
  const scriptPath = join(__dirname, '../../hooks/set-state.mjs')
  installHooks(settingsPath, scriptPath, {
    existsSync: fs.existsSync,
    readFileSync: (path: string, enc?: string) => fs.readFileSync(path, enc as BufferEncoding | undefined).toString(),
    writeFileSync: fs.writeFileSync,
  }, Date.now())
}

app.whenReady().then(() => {
  createWindow()
  tray = new AppTray(toggleWindow, setupHooks, () => { quitting = true; app.quit() })

  const quotaPoller = new QuotaPoller()
  const statusWatcher = new StatusWatcher()
  const notifier = new Notifier()
  let lastQuotas: import('../core/quota.js').ModelQuota[] = []
  let lastViews: import('../core/status-machine.js').SessionView[] = []

  win?.webContents.once('did-finish-load', () => {
    quotaPoller.start((data) => {
      win?.webContents.send('quota:update', data)
      if (Array.isArray(data)) { lastQuotas = data; notifier.push(lastViews, lastQuotas) }
    })
    statusWatcher.start((views) => {
      lastViews = views
      win?.webContents.send('sessions:update', views)
      const now = new Date().toLocaleTimeString()
      tray?.update(mergeGlobalStatus(views), views.length, now)
      notifier.push(lastViews, lastQuotas)
    })
  })

  app.on('window-all-closed', () => { /* 常驻:托盘保持 */ })
})
