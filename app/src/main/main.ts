import { app, BrowserWindow, ipcMain } from 'electron'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { QuotaPoller } from './quota-poller.js'
import { StatusWatcher } from './status-watcher.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
let win: BrowserWindow | null = null

function createWindow(): void {
  win = new BrowserWindow({
    width: 900,
    height: 700,
    backgroundColor: '#0a0e14',
    webPreferences: {
      preload: join(__dirname, '../preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.loadFile(join(__dirname, '../../renderer/index.html'))
}

app.whenReady().then(() => {
  createWindow()

  const quotaPoller = new QuotaPoller()
  const statusWatcher = new StatusWatcher()
  quotaPoller.start((data) => win?.webContents.send('quota:update', data))
  statusWatcher.start((views) => win?.webContents.send('sessions:update', views))

  app.on('window-all-closed', () => { /* 常驻,不退出;托盘在 Task 7 接管 */ })
})