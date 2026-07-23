# Claude Manager —— Mini 模式设计文档

日期：2026-07-23
父设计：[2026-07-22-claude-manager-electron-design.md](./2026-07-22-claude-manager-electron-design.md)

## 目标

在现有 Claude Manager 上加一个 **Mini 模式**：一个无边框的小窗口，常驻桌面（默认贴屏边），只展示两样信息：

1. **Claude 会话全局状态灯**（红/黄/绿——与现有托盘同色同义）。
2. **最紧迫模型的 token 用量**（已用百分比 + 进度条，进度条颜色按用量三色）。

适用场景：副屏/主屏角落一眼看 Claude 状态 + token 余量，不打开主窗口。

## 需求确认要点（用户确认）

- **三灯 = Claude 会话全局合并状态**（与托盘同义）。
- **token 展示 = 进度条 + 百分比**（最紧迫模型，进度条按 usedPct 三色着色）。
- **进出方式 = 托盘菜单切换**（`Mini 模式` / `详细模式` 互斥）。
- **补丁**：主窗 `.topbar` 加「Mini 模式」按钮，等价于托盘菜单项，IPC 通道 `detail:switch-to-mini`。
- **常驻行为**：无边框 + 置顶 + 可拖动 + 贴边自动隐藏（完整实现）。
- **拖动**：抓标题栏或非交互区拖动；位置持久化（跨重启保留）。
- **贴边隐藏**：拖到屏幕**左边或右边**（任一边 <10px），松手即进入隐藏态，窗口滑出仅留 4px 边线；鼠标移到边线则滑入。**顶/底边不触发贴边**。

## 架构：在现有双进程上加第二个 BrowserWindow

**核心原则：复用一切现有 data 与 core，不重复实现。**

```
app/
├── main/
│   ├── main.ts                  # 改动:加 createMiniWindow() + 模式状态(谁可见)
│   ├── tray.ts                  # 改动:菜单加「Mini/详细」项 + 模式切换回调
│   ├── mini-window.ts           # 新文件:创建 + 管理 mini 窗口(置顶/拖动/贴边/持久化)
│   ├── mini-mode-state.ts       # 新文件:互斥的「当前模式」状态机(详细|Mini|都隐藏)
│   └── ...（其他不动）
├── core/
│   ├── model-picker.ts          # 新文件:从 ModelQuota[] 选最紧迫模型(纯函数,可测)
│   └── ...（其他不动）
└── renderer/
    ├── index.html               # 主窗口(不变)
    ├── mini.html                # 新文件:Mini 窗口 HTML(独立入口)
    ├── mini.ts                  # 新文件:Mini 渲染逻辑(订阅 quota/sessions IPC)
    └── ...（其他不动）
```

**数据流**：Mini 窗口**复用主进程同一条 IPC 流**——`quota:update` 和 `sessions:update` 都会同时 fan-out 到主窗口和 Mini 窗口（哪个可见就推给哪个）。Mini 渲染进程独立（自己的 BrowserWindow + preload + webContents），但订阅的 IPC 通道名相同。

**Mini 窗口所需的 IPC 订阅**（与主窗口重叠）：
- `quota:update` → 渲染进度条 + 百分比
- `sessions:update` → 渲染三灯（用 `mergeGlobalStatus(views)`）

## Mini 窗口形态（由用户批准的原型决定）

### 布局（无边框，约 180×56 px）

```
┌────────────────────────────────────────────┐
│ ●busy  1会话         [─]   [↗]   [×]       │  ← 标题栏(自绘):状态文字+会话数+控件
│                                            │
│  ●─●─●          █████████░░░░  72%          │  ← 三灯(同列)+ 进度条+数字
│  绿  黄  红     video 已用                  │  ← 灯色注释+模型名+百分比
└────────────────────────────────────────────┘
```

- **标题栏行**：左 = 状态点 + 全局状态文字 + 会话数；右 = 三个无边框控件（**隐藏到托盘 [─]** / 切换到详细 [↗] / 退出应用 [×]）。注意：因 alwaysOnTop + skipTaskbar，OS 级「最小化」语义不适用；此处的 [─] 表示「隐藏窗口回到托盘常驻」（不是销毁），[×] 是「退出应用进程」。
- **三灯**：单列垂直排 `绿/黄/红`，同一时刻**只亮一个**——亮的 = `mergeGlobalStatus(views)`；全灭 = 无会话。**completed 状态已并入 idle**(语义合并),所以 mini 灯列没有蓝色——绿灯覆盖「完成 + 空闲」。
- **进度条**：从 `QuotaPoller` 的 models 里选 `intervalRemainingPct` 最小的（即 usedPct 最大的）；按 `usedPct` 三色着色（<50 绿/50–80 黄/>80 红）。

### 三种典型状态渲染

- **有人在忙（红）**：标题栏 `●busy 1会话`；灯列红亮；进度条用最紧迫模型。
- **有人在等确认（黄）**：标题栏 `●wait 1会话`；灯列黄亮；可叠加系统通知（已存在逻辑）。
- **全空闲（绿）**：标题栏 `●idle 2会话`；灯列绿亮；进度条低用量。

## 详细设计

### 1. Mini 窗口创建与管理（`main/mini-window.ts`）

**BrowserWindow 配置**：

```ts
new BrowserWindow({
  width: 180, height: 56,
  frame: false,                 // 无边框
  alwaysOnTop: true,            // 置顶
  skipTaskbar: true,            // 不在任务栏
  focusable: false,             // 不抢焦点(可选;alwaysOnTop 时仍可能抢)
  resizable: false,
  minimizable: false,
  maximizable: false,
  hasShadow: false,             // 无边框不要默认阴影
  transparent: false,           // 用主题色不透明底
  show: false,                  // 默认隐藏,由 mode-state 决定何时显示
  webPreferences: {
    preload: <preload.cjs>,     // 复用现有 preload
    contextIsolation: true,
    nodeIntegration: false,
  },
})
```

**生命周期**：
- 应用启动时 `createMiniWindow()` 立即创建（但 `show: false`）——预加载好，模式切换时不闪烁。
- IPC fan-out：`quota:update`/`sessions:update` 在 main.ts 里改为判断每个 BrowserWindow 是否可见，再决定是否 `send`——避免给隐藏窗口推送数据。

**关闭行为**：
- `win.on('close', e => { if (!quitting) { e.preventDefault(); hideMini() } })` —— 复用现有的「关窗只藏」模式。
- [×] 按钮 → 真正退出（设置 `quitting = true; app.quit()`）。

**拖动**：
- Mini 窗口 webContents 启用 `webPreferences.preload` 注入一个 IPC：`request-move-window: { dx, dy }`——渲染端响应 mousedown/move 把增量发给主进程，主进程 `win.setPosition(x+dx, y+dy)`。这样 Electron 的 native drag（需要 frame:true）我们就不依赖了。

**贴边自动隐藏**（核心交互）：
- 拖动结束（mouseup 或失去焦点）→ 主进程 `win.getBounds()`，若**左边或右边**距屏边 <10px：
  - 计算「贴边方向」（左/右）。**顶/底边不触发贴边**（避免横长窗口贴顶/底视觉违和）——松手后 mini 弹回不贴边状态。
  - 隐藏动画：tween 300ms 把窗口位置滑到只剩 4px 边线露出。
  - 状态进入「hidden」：`win.setIgnoreMouseEvents(true)`（鼠标穿透那条边线除外） + 启动边缘 hot-zone 检测。
- 边缘 hot-zone：mini 注册一个全局 `mouseMove` 监听（用 `screen.getCursorScreenPoint()`），鼠标进入那条 4px 边线所在的屏幕边区域内 → 滑出窗口恢复原位 + 取消 `setIgnoreMouseEvents`。
- 退出隐藏（用户拖动时） → 立即恢复显示并取消 hot-zone。

**位置持久化**：
- 使用 Electron 自带 `app.getPath('userData')` 下的 `mini-window-state.json`（不引入 electron-store 依赖），存 `{x, y, width, height, hiddenSide}`。
- 启动时读：若 x/y 仍在当前显示器范围内 → 用之；否则居中。
- 拖动结束 + 贴边时写。

### 2. 模式状态机（`main/mini-mode-state.ts`）

`Mode` 是**当前可见状态**的描述，不是互斥开关：

```
type Mode = 'detail' | 'mini' | 'both-hidden' | 'both-visible'
```

- 启动默认 `detail`（与现状一致）。
- 托盘菜单的「Mini 模式 / 详细模式」**互斥触发**：点哪个就只显示哪个（即如果当前不是该模式，先 hide 另一个，再 show 这个）。具体效果是：点 `Mini 模式` → `mini`；点 `详细模式` → `detail`。
- 用户也能从窗口自身的关闭按钮进入 `both-hidden`（关掉当前窗口不切到另一个，保留托盘常驻）。
- Mini 窗口的 [↗] 按钮 = 等价于「切到 detail」（与托盘点「详细模式」同效）。
- 单一职责枚举——比让 tray/main/mini-window 三处互相调用清晰，便于后续加新模式（如「split mode」）。

### 3. 最紧迫模型选择（`core/model-picker.ts`，纯函数可测）

```ts
// ModelQuota 类型复用 core/quota.ts 的定义(此处仅示意字段)
export interface ModelQuotaRef { name: string; intervalRemainingPct: number }
export function pickMostUrgent(quotas: ModelQuotaRef[]): ModelQuotaRef | null {
  if (!quotas.length) return null
  // 「用量最高」= remainingPct 最小
  return quotas.reduce((a, b) => a.intervalRemainingPct < b.intervalRemainingPct ? a : b)
}
```

简单纯函数，单测覆盖：空数组 / 单元素 / 多元素取最小 / 多个并列取第一个。

### 4. Mini 渲染层（`renderer/mini.html` + `renderer/mini.ts`）

- `mini.html`：独立 HTML，挂 `<div id="title">`、`<div id="lights">`、`<div id="quota">`。通过 `<script type="module" src="./mini.ts">`（Vite 编译）。
- `mini.ts`：
  - 订阅 `window.claudeManager.onQuota(data => renderQuota(data))`：调 `pickMostUrgent(data)`，渲染进度条和百分比。
  - 订阅 `window.claudeManager.onSessions(views => renderLights(mergeGlobalStatus(views)))`：三灯亮/灭。
  - 拖动：mousedown on 非控件区域 → mousemove 时发 `window.claudeManager.moveWindow(dx, dy)`。
  - 控件：[─] 调 hide；[↗] 调 switch-to-detail；[×] 调 quit。
- preload 暴露新 API：`{ moveWindow, hideMini, switchToDetail, quit }` —— 都是单向 IPC，渲染进程不直接拿主进程 API。

### 5. IPC fan-out 改造（`main/main.ts`）

现状：

```ts
quotaPoller.start((data) => {
  win?.webContents.send('quota:update', data)
  ...
})
```

改造为：

```ts
quotaPoller.start((data) => {
  for (const w of [mainWindow, miniWindow]) if (w && !w.isDestroyed() && w.isVisible()) w.webContents.send('quota:update', data)
  ...
})
```

`sessions:update` 同理。这样隐藏的窗口不会被无意义数据唤醒。

## 错误处理

- **mmx 失败/超时**：mini 显示「—%」+ 进度条灰色（与主窗口「数据过期」语义一致）。
- **无 sessions**：三灯全灭 + 标题栏显示「无会话」。
- **mini 窗口被强行关闭**（如 Cmd+W 等键盘）：被 close 事件拦截，回归隐藏态；不会销毁。
- **位置持久化文件损坏**：启动时校验，损坏则用默认居中位置。
- **多屏拔插导致 mini 落出屏外**：启动读状态时校验 bounds 是否在任一 `screen.getAllDisplays()` 内，不在则用 `screen.getPrimaryDisplay().workArea` 居中。

## 测试

- **新增单测**：
  - `core/model-picker.test.ts`：空数组、单元素、多元素取最小、并列取第一个。
- **手动端到端验证**：
  1. 托盘点 `Mini 模式` → 主窗隐藏、Mini 出现、显示当前 token 进度条 + 灯。
  2. 触发 Claude 钩子让一个会话 busy → Mini 红灯亮。
  3. 拖 mini 到屏边松手 → mini 滑出隐藏到 4px 边；鼠标靠近 → 滑出恢复。
  4. Mini 关闭再开 → 位置记得。
  5. Mini 退出应用 → 进程真退。
- **不新增 IPC 测试**（fan-out 太简单，手测足够）。

## 非目标（YAGNI）

- 不做 mini 窗口自定义颜色/字号（沿用主窗口色板）。
- 不做 mini 窗口的右键菜单（用自绘控件 + 拖动够了）。
- 不做 mini 窗口的快捷键切换（托盘切换够用，避免全局热键冲突）。
- 不做 mini 显示在哪个屏幕的多屏选择逻辑（用上次位置 + 屏内校验即可）。

## 与父设计的关系

父设计的所有数据源（`QuotaPoller`、`StatusWatcher`、`core/status-machine.ts`、`core/quota.ts`）**完全复用**，mini 不重新写任何业务逻辑，只新增：
- 一个 BrowserWindow 实例
- 一个 Mini 模式状态枚举
- 一个 IPC fan-out 改造（main.ts ~10 行）
- 一个 `pickMostUrgent` 纯函数 + 一个 `mini-window.ts` 管理类
- 一个独立 HTML/TS 的 mini 渲染层