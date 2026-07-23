import { Tray, Menu, nativeImage, type NativeImage } from 'electron'
import type { DisplayStatus } from '../core/status-machine.js'

const COLOR: Record<DisplayStatus, string> = {
  busy: '#34d399', waiting: '#fbbf24', error: '#f87171',
  completed: '#60a5fa', idle: '#4a5568',
}

function dotIcon(hex: string): NativeImage {
  // 16x16 纯色圆点 SVG -> dataURL
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="6" fill="${hex}"/></svg>`
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
}

export class AppTray {
  private tray: Tray
  constructor(
    private onToggleWindow: () => void,
    private onSetupHooks: () => void,
    private onQuit: () => void,
    private onSwitchToMini: () => void,
    private onSwitchToDetail: () => void,
  ) {
    this.tray = new Tray(dotIcon(COLOR.idle))
    this.update('idle', 0, '--')
  }

  update(status: DisplayStatus, sessionCount: number, updatedAt: string): void {
    this.tray.setImage(dotIcon(COLOR[status]))
    this.tray.setToolTip(`Claude Manager · ${status} · ${sessionCount} 会话 · ${updatedAt}`)
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示 / 隐藏窗口', click: this.onToggleWindow },
      { label: 'Mini 模式', click: () => this.onSwitchToMini() },
      { label: '详细模式', click: () => this.onSwitchToDetail() },
      { type: 'separator' },
      { label: '安装钩子 (Setup Hooks)', click: this.onSetupHooks },
      { type: 'separator' },
      { label: '退出', click: this.onQuit },
    ]))
  }
}
