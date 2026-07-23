import { app, BrowserWindow, ipcMain, screen } from 'electron'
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
import { MiniWindow } from './mini-window.js'
import { plan as planMode, type Mode } from './mini-mode-state.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
let mainWin: BrowserWindow | null = null
let mini: MiniWindow | null = null
let mode: Mode = 'detail'
let tray: AppTray | null = null
let quitting = false
let lastQuotas: import('../core/quota.js').ModelQuota[] = []
let lastViews: import('../core/status-machine.js').SessionView[] = []

function createMainWindow(): void {
  mainWin = new BrowserWindow({
    width: 900, height: 700, backgroundColor: '#0a0e14',
    webPreferences: {
      preload: join(__dirname, '../preload.cjs'),
      contextIsolation: true, nodeIntegration: false,
    },
  })
  mainWin.loadFile(join(__dirname, '../../renderer/index.html'))
  mainWin.on('close', (e) => {
    if (!quitting) { e.preventDefault(); mainWin?.hide() }
  })
}

function toggleWindow(): void {
  if (!mainWin) return
  mainWin.isVisible() ? mainWin.hide() : mainWin.show()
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

function sendAll(channel: string, payload: unknown): void {
  for (const w of [mainWin, mini?.win]) {
    if (w && !w.isDestroyed() && w.isVisible()) w.webContents.send(channel, payload)
  }
}

function switchMode(target: 'detail' | 'mini'): void {
  const { plan: p } = planMode(mode, target)
  mode = p.detailVisible && p.miniVisible ? 'both-visible'
    : p.detailVisible ? 'detail'
    : p.miniVisible ? 'mini' : 'both-hidden'
  if (p.detailVisible) mainWin?.show(); else mainWin?.hide()
  if (p.miniVisible) mini?.show(); else mini?.hide()
  if (mini?.win?.isVisible()) {
    sendAll('quota:update', lastQuotas)
    sendAll('sessions:update', lastViews)
  }
}

app.whenReady().then(() => {
  createMainWindow()
  mini = new MiniWindow({
    preloadPath: join(__dirname, '../preload.cjs'),
    rendererIndexPath: join(__dirname, '../../renderer/mini.html'),
    statePath: join(app.getPath('userData'), 'mini-window-state.json'),
    displays: screen.getAllDisplays(),
    fs: {
      readFileSync: (p) => fs.readFileSync(p, 'utf8'),
      writeFileSync: (p, s) => fs.writeFileSync(p, s),
      existsSync: (p) => fs.existsSync(p),
    },
    screenApi: { getCursorScreenPoint: () => screen.getCursorScreenPoint() },
    setQuitting: (v) => { quitting = v },
    isQuitting: () => quitting,
  })
  tray = new AppTray(toggleWindow, setupHooks, () => { quitting = true; mini?.dispose(); app.quit() },
    () => switchMode('mini'),
    () => switchMode('detail'))

  ipcMain.on('mini:move-by', (_e, { dx, dy }) => { mini?.moveBy(dx, dy) })
  ipcMain.on('mini:hide', () => { switchMode('detail') })
  ipcMain.on('mini:switch-to-detail', () => { switchMode('detail') })
  ipcMain.on('mini:quit', () => { quitting = true; mini?.dispose(); app.quit() })
  ipcMain.on('mini:drag-start', () => { mini?.onDragStart() })
  ipcMain.on('mini:drag-end', () => { mini?.onMouseUp() })

  const quotaPoller = new QuotaPoller()
  const statusWatcher = new StatusWatcher()
  const notifier = new Notifier()

  mainWin?.webContents.once('did-finish-load', () => {
    quotaPoller.start((data) => {
      sendAll('quota:update', data)
      if (Array.isArray(data)) { lastQuotas = data; notifier.push(lastViews, lastQuotas) }
    })
    statusWatcher.start((views) => {
      lastViews = views
      sendAll('sessions:update', views)
      const now = new Date().toLocaleTimeString()
      tray?.update(mergeGlobalStatus(views), views.length, now)
      notifier.push(lastViews, lastQuotas)
    })
  })

  app.on('window-all-closed', () => { /* 常驻:托盘保持 */ })
})