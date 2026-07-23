# Claude Manager —— Electron 桌面管理程序设计文档

日期：2026-07-22

## 目标

把现有的 token plan 终端监控程序，重构为一个 **Electron 桌面管理程序**，在一个界面里查看：

1. **Token Plan 状态**：各模型的已用量 / 剩余、三色着色、重置倒计时（沿用现终端版的展示逻辑，用 TS 重写）。
2. **Claude Code 运行状态**：每个活跃 Claude 会话当前在做什么——执行中 / 等待确认 / 出错 / 完成 / 空闲，实时更新。

窗口 + 系统托盘常驻，有 Claude 等权限或 token 快用完时主动提醒。

## 设计来源

本设计融合了两篇公开文章的做法：

- **Code Light**（CSDN，cuihuapeng/code-light-ai）：生命周期钩子写状态文件 + 托盘程序扫描 + 多会话优先级合并 + 自愈清理。数据源用文件，零端口零网络。
- **涛哥的红绿灯副屏**（掘金，chenfengyan…）：精确的 hook 事件映射；**状态机 + 3 秒缓冲防抖**；区分两种黄灯（等确认 vs 本轮间隙）；状态在内存单一维护，前端不算状态。

本方案取两者之长：**钩子写文件（可靠）+ 主进程内存状态机（防抖，含 3 秒缓冲）**。

## 需求确认要点

- 全新 Electron 应用，逻辑用 JS/TS 重写，不复用 Python。
- 窗口 + 系统托盘都要，关窗口不退出（隐藏到托盘）。
- Claude 状态数据源：**生命周期钩子上报**（非轮询官方 sessions 目录）。
- 钩子写自建目录 `~/.claude-manager/sessions/`，跨平台脚本（Windows + *nix）。
- 托盘图标：**常亮 + 不同颜色**（不闪烁）。
- 主动提醒：Claude 等权限时、token 快用完时。

## 架构：Electron 双进程 + 可测纯逻辑

采用**主进程做数据层 + 渲染进程做 UI + core 纯逻辑**。核心判断：所有 IO 与系统集成放常驻的主进程，展示放渲染进程，可测的计算逻辑抽成无依赖的纯函数。

```
app/
├── main/                    # 主进程 (Node,常驻)
│   ├── main.ts              # 入口:创建窗口、托盘、启动采集器
│   ├── tray.ts              # 系统托盘图标 + 菜单(常亮变色)
│   ├── quota-poller.ts      # 定时 spawn mmx,推送配额数据
│   ├── status-watcher.ts    # 每秒扫描 ~/.claude-manager/sessions/,驱动状态机
│   ├── hooks-installer.ts   # Setup Hooks:合并写入 ~/.claude/settings.json + 部署脚本
│   ├── notifier.ts          # 提醒判定 + 系统通知(对比上轮状态)
│   └── ipc.ts               # IPC 通道注册
├── core/                    # 纯逻辑 (无 Electron/IO,可单测)
│   ├── quota.ts             # 已用量计算、阈值着色、重置倒计时格式化
│   ├── status-machine.ts    # 状态机:3 秒缓冲、两种黄灯、多会话优先级合并、自愈清理
│   └── alerts.ts            # 提醒判定:新 waiting / 跨阈值 的 diff 逻辑
├── renderer/                # 渲染进程 (UI,只展示,无 Node 权限)
│   ├── index.html
│   ├── app.ts               # 订阅 IPC,渲染两个面板
│   ├── quota-panel.ts
│   └── session-panel.ts
├── hooks/                   # 部署给 Claude Code 的钩子脚本
│   ├── set-state.cmd        # Windows
│   └── set-state.sh         # *nix
└── preload.ts               # contextBridge 暴露只读 IPC API
```

**进程职责边界：**
- **主进程**：所有 IO（spawn mmx、扫描/读文件、写 settings.json）、系统集成（托盘、系统通知）、状态机与提醒判定。常驻——窗口关了也在跑。
- **core/**：纯函数，不 import Electron、不做 IO。主进程调用它计算，测试直接测它。可测性的关键接缝。
- **渲染进程**：通过 preload 暴露的只读 API 订阅数据，纯展示。`contextIsolation: true`、`nodeIntegration: false`。

**数据流**：采集器（IO）→ 调 core 计算 → IPC push → 渲染进程订阅展示；notifier 拿计算结果对比上轮 → 系统通知 + 更新托盘颜色。

将来若要把状态接到外接硬件（墨水屏/红绿灯），只需新增一个消费 core 输出的渲染端，采集层与 core 不动。

## Claude 状态采集与状态机

### 钩子事件映射（写文件,非网络）

Setup Hooks 把钩子注册到 `~/.claude/settings.json` 的 `hooks` 段（**合并写入,先备份,不破坏现有 env/permissions/plugins**）：

| Hook 事件 | 写入状态 | 含义 |
|-----------|---------|------|
| `UserPromptSubmit` | `busy` | 红:开始干活 |
| `PreToolUse` | `busy` | 红:执行工具中(持续) |
| `PreToolUse`（工具=AskUserQuestion 等询问类） | `waiting-persistent` | 黄:等你确认,**不倒计时**,直到回复 |
| `Stop` | `waiting-buffered` | 黄:本轮结束,**启动 3 秒倒计时** |
| `SessionEnd`（若可用） | `completed` | 绿:任务结束(并入 idle) |

每个钩子把 `{sessionId, cwd, name, state, timestamp}` 写进 `~/.claude-manager/sessions/<会话ID>.json`。钩子脚本跨平台（Windows `.cmd` / *nix `.sh`），逻辑极简：拿会话信息 → 写一个 JSON 文件。

### 主进程状态机（core/status-machine.ts,纯逻辑可测）

每秒扫描目录并应用规则（当前时间由主进程注入,保持函数纯粹）：

- 收到 `busy` → 立即红灯,**取消该会话任何倒计时**。
- 收到 `waiting-buffered`（Stop）→ 黄灯 + **3 秒倒计时**；3 秒内来新 `busy` → 取消、回红；3 秒到 → 转 `idle` 绿灯。**这是防抖核心**,避免 Agent 思考间隙灯狂闪。
- 收到 `waiting-persistent`（AskUserQuestion）→ 持续黄灯,直到该会话有新事件。

**多会话合并优先级**：`error > waiting > busy > idle` → 决定托盘全局颜色。

**自愈清理规则**（借鉴 Code Light,抽进纯函数；2026-07-22 修订为「空闲/完成会话常驻显示」）：
- **唯一移除规则**：>5min 无新事件 → 删除会话,所有状态一视同仁。
- **completed**：已去掉 10s TTL。常驻显示 `status='idle'`（completed 语义合并到空闲,共用绿灯),同样只受 5min stale 约束（开着但本轮已完成的会话不应突然消失,用户多窗口场景）。
- **waiting-buffered**：age>=3s 仍映射为 `status='idle'`（3 秒缓冲防抖保留),但 idle 的 view **正常产出、不被丢弃**,常驻显示。
- **waiting-persistent**：**豁免 stale**（真在等用户确认,可能等很久,不该 5min 消失）；其余状态一视同仁走 5min stale。

**两种黄灯的区别对待**：只有 `waiting-persistent`（真的在等你）才触发「等待确认」提醒；`waiting-buffered`（间隙）不提醒。

## Token Plan 采集（quota-poller.ts）

- 定时 `spawn` `mmx quota show --output json`（Windows 上解析 `mmx.cmd` 全路径,等价于现终端版的 `shutil.which` 处理）。
- 默认 60s（可配）。解析交给 `core/quota.ts`。
- 容错沿用终端版：失败/超时/非法 JSON → 保留上次成功数据 + UI 标「数据过期」,不崩溃；首次失败推错误态。

## UI 与托盘

### 主窗口（渲染进程）

**布局与视觉已由原型确定**（见 `prototype-claude-manager.html`）：**深色仪表盘风格,上下分区同屏**——上半区 Claude 会话,下半区 Token Plan。等宽字体做数据列,会话卡片左侧用状态色发光光带一眼标出优先项。

- **Claude 会话面板**（上）：列出每个活跃会话——名字、pid、项目目录(cwd)、状态徽标、多久没动/完成于。状态配色与托盘一致（红=工作中 / 黄=等待 / 绿=空闲+完成 / 灰=无会话）。按优先级排序（等待、错误排前面）。
- **Token Plan 面板**（下）：各模型中文名+原名、已用量进度条、三色着色（<50 绿/50–80 黄/>80 红）、区间用量、重置倒计时。

关窗口不退出（拦截 `close`,隐藏到托盘）。

### 系统托盘（常亮变色,不闪烁）

- 彩色圆点,颜色 = 全局状态合并结果：
  - 红 = busy（工作中）
  - 黄 = waiting（等待）
  - 绿 = idle（空闲,completed 已并入,常驻显示直到 5min 无活动）
  - 灰 = 无会话
- 悬停 tooltip：全局状态 + 活跃会话数 + 最后更新时间。
- 菜单：显示/隐藏主窗口、安装钩子(Setup Hooks)、开机自启(可选)、退出。

## 提醒（notifier.ts,主进程,系统通知）

通过对比**上一轮状态**做 diff,只在状态跃迁时弹一次,避免重复轰炸：

- **Claude 等权限**：某会话新进入 `waiting-persistent` → 弹「<会话名> 正在等待确认」。
- **Token 快用完**：某模型已用量首次跨过阈值（>80% 变红）→ 弹「<模型> 已用 X%」。

diff 逻辑（本轮 vs 上轮）抽进 `core/alerts.ts` 纯函数,可测。

## 错误处理

- mmx 失败/超时/非法 JSON → 保留上次成功配额 + UI 标「数据过期」,不崩溃。
- 钩子未安装 / 自建 sessions 目录不存在 → Claude 面板显示「未检测到会话（是否已安装钩子?）」引导去 Setup Hooks。
- 钩子写坏/半写的 JSON → 解析容错跳过该文件,不影响其他会话。
- Setup Hooks 写 settings.json 前**先备份、合并而非覆盖**；写失败给出明确提示。

## 测试

- **core/ 三个模块全部单元测试**（测试重点,用真实样例）：
  - `quota.ts`：mmx 的真实 JSON 样例。
  - `status-machine.ts`：3 秒缓冲的时序场景（busy→Stop→3s→idle；Stop→2s→busy→取消倒计时）、两种黄灯、多会话优先级合并、自愈清理。当前时间作为参数注入,便于测时序。
  - `alerts.ts`：状态 diff 触发场景（新 waiting、跨阈值、重复不再弹）。
- 主进程采集器/IPC/托盘/钩子安装、渲染进程 UI：手动端到端验证（跑起来看托盘变色、看两个面板、触发一次 waiting 看通知、Setup Hooks 后确认 settings.json 合并正确）。

## 技术栈

- Electron + TypeScript。
- 渲染层构建：Vite。
- 测试：Vitest。
- 包管理：pnpm（Node 生态新应用）。

## 非目标（YAGNI）

- 不做外接硬件（墨水屏/红绿灯）渲染端,本期只留 core 输出的接缝。
- 不做网络/HTTP 服务、不开端口（钩子用写文件）。
- 不做历史统计图表（stats-cache.json 趋势）。
- 不做 todos/tasks 明细展示。
- 不保留 Python 终端版（重构替代）。
