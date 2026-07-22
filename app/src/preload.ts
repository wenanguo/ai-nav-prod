import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('claudeManager', {
  onQuota: (cb: (data: unknown) => void) =>
    ipcRenderer.on('quota:update', (_e, data) => cb(data)),
  onSessions: (cb: (data: unknown) => void) =>
    ipcRenderer.on('sessions:update', (_e, data) => cb(data)),
})