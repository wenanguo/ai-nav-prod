# Claude Manager (Electron)

桌面管理程序:一个深色仪表盘里查看 MiniMax token plan 各模型已用量,以及每个 Claude Code 会话的实时状态(工作中/等待确认/出错/完成/空闲)。窗口 + 系统托盘常驻,等权限或 token 快用尽时系统通知提醒。

## 依赖

- Node 20+、pnpm
- 本地已安装并登录 `mmx-cli`(token 数据源)
- Claude Code CLI(会话状态数据源)

## 开发运行

    cd app
    pnpm install
    pnpm build
    pnpm dev

## 安装钩子

首次使用点托盘菜单「安装钩子 (Setup Hooks)」,会把生命周期钩子合并写入 `~/.claude/settings.json`(自动备份原文件),并部署 `hooks/set-state.mjs`。之后正常用 Claude Code,会话状态会自动出现。

## 架构

- `src/core/` — 纯逻辑(配额计算、状态机、提醒 diff),无 Electron/IO,Vitest 覆盖。
- `src/main/` — 主进程:采集器(mmx / 扫描会话文件)、托盘、通知、钩子安装。
- `src/preload.ts` — contextBridge 只读桥接。
- `renderer/` — 深色仪表盘 UI。

## 状态与颜色

- 会话:红=工作中 / 黄=等待 / 蓝=完成 / 灰=空闲;托盘取所有会话最高优先级(error>waiting>busy>completed>idle)。
- Token 已用量:<50 绿 / 50–80 黄 / >80 红。

## 测试

    pnpm test
