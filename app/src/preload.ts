import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('claudeManager', {
  onQuota: (cb: (data: unknown) => void) =>
    ipcRenderer.on('quota:update', (_e, data) => cb(data)),
  onSessions: (cb: (data: unknown) => void) =>
    ipcRenderer.on('sessions:update', (_e, data) => cb(data)),
  moveWindow: (dx: number, dy: number) => ipcRenderer.send('mini:move-by', { dx, dy }),
  hideMini: () => ipcRenderer.send('mini:hide'),
  switchToDetail: () => ipcRenderer.send('mini:switch-to-detail'),
  switchToMini: () => ipcRenderer.send('detail:switch-to-mini'),
  quit: () => ipcRenderer.send('mini:quit'),
  dragStart: () => ipcRenderer.send('mini:drag-start'),
  dragEnd: () => ipcRenderer.send('mini:drag-end'),
})