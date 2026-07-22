# Claude Manager (Electron) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 token plan 终端监控重构为 Electron 桌面管理程序,在一个深色仪表盘里查看各模型 token 已用量与每个 Claude Code 会话的实时运行状态,窗口+托盘常驻并主动提醒。

**Architecture:** Electron 双进程 + `core/` 纯逻辑。主进程(Node,常驻)负责所有 IO(spawn mmx、扫描/读写文件、托盘、系统通知),渲染进程只展示(通过 preload 只读订阅 IPC,无 Node 权限),`core/` 是无 Electron/无 IO 的纯函数(配额计算、状态机、提醒 diff),是测试重点。Claude 状态用生命周期钩子写 JSON 文件到 `~/.claude-manager/sessions/`,主进程每秒扫描并跑内存状态机(含 3 秒缓冲防抖)。

**Tech Stack:** Electron + TypeScript + Vite(渲染层) + Vitest(测试) + pnpm。Node v24。

## Global Constraints

- 应用根目录:`app/`(仓库根 `D:\project\ai-nav-prod` 下),与现有 Python `quota_monitor/` 共存,不删旧代码。
- 包管理器:pnpm(已装 10.32.1)。所有命令在 `app/` 目录内运行。
- 语言:TypeScript,严格模式(`strict: true`)。
- `core/` 模块严禁 import `electron`、严禁做 IO(无 fs/child_process/网络)。当前时间一律由调用方作为参数注入。
- 渲染进程:`contextIsolation: true`、`nodeIntegration: false`,只能通过 preload 的 `contextBridge` 暴露的只读 API 访问数据。
- Token 已用量阈值:已用 <50 绿、50–80(含端点)黄、>80 红。已用% = 100 − 剩余%。
- 会话状态优先级合并:`error > waiting > busy > completed > idle`。
- 状态机 3 秒缓冲:`Stop` → waiting-buffered(黄)+ 3 秒倒计时;3 秒内来 busy → 取消回红;3 秒到 → idle(绿)。`AskUserQuestion` 类工具 → waiting-persistent(黄,不倒计时)。
- 自愈清理:>5min(300000ms)无活动删除会话;completed 保留 10s(10000ms)后清理。
- 托盘颜色(常亮不闪):红=busy、黄=waiting、绿=idle、蓝=completed、灰=无会话。
- mmx 命令固定 `mmx quota show --output json`;Windows 用 `shutil.which` 的等价物(`which`/解析 `.cmd`)。
- 数据源命令超时、失败、非法 JSON 一律不崩溃,保留上次成功数据 + UI 标「数据过期」。
- 钩子写 `~/.claude/settings.json` 前先备份、合并(不覆盖现有 env/permissions/plugins)。

---

### Task 1: app/ 工程骨架与工具链

**Files:**
- Create: `app/package.json`
- Create: `app/tsconfig.json`
- Create: `app/vitest.config.ts`
- Create: `app/.gitignore`
- Create: `app/src/core/.gitkeep`

**Interfaces:**
- Consumes: 无
- Produces: 可运行 `pnpm test`(Vitest)、`pnpm typecheck`(tsc) 的 TS 工程。

- [ ] **Step 1: 创建 package.json**

`app/package.json`:

```json
{
  "name": "claude-manager",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "typescript": "^5.6.0",
    "vitest": "^2.1.0",
    "@types/node": "^22.0.0"
  }
}
```

- [ ] **Step 2: 创建 tsconfig.json**

`app/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": ["node", "vitest/globals"],
    "outDir": "dist"
  },
  "include": ["src", "vitest.config.ts"]
}
```

- [ ] **Step 3: 创建 vitest 配置和 gitignore**

`app/vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.test.ts'],
  },
})
```

`app/.gitignore`:

```
node_modules/
dist/
```

创建空占位 `app/src/core/.gitkeep`(空文件)。

- [ ] **Step 4: 安装依赖并验证工具链**

Run: `cd app && pnpm install`
Expected: 成功生成 `node_modules` 和 `pnpm-lock.yaml`。

Run: `cd app && pnpm typecheck`
Expected: 无输出、退出码 0(无 TS 文件也应通过)。

Run: `cd app && pnpm test`
Expected: Vitest 报 "No test files found"(退出码 1 属正常,因还没测试)。

- [ ] **Step 5: Commit**

```bash
git add app/package.json app/tsconfig.json app/vitest.config.ts app/.gitignore app/src/core/.gitkeep app/pnpm-lock.yaml
git commit -m "chore: scaffold Electron app TypeScript toolchain"
```

---

### Task 2: core/quota.ts — 配额纯逻辑

**Files:**
- Create: `app/src/core/quota.ts`
- Test: `app/src/core/quota.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `type QuotaStatus = 'green' | 'yellow' | 'red'`
  - `interface ModelQuota { name: string; intervalRemainingPct: number; intervalUsed: number; intervalTotal: number; intervalResetMs: number }`
  - `USED_YELLOW_THRESHOLD = 50`、`USED_RED_THRESHOLD = 80`
  - `usedPct(remainingPct: number): number` → `100 - remainingPct`
  - `usedStatus(usedPct: number): QuotaStatus` → <50 green / 50–80 yellow / >80 red
  - `formatDuration(ms: number): string` → 如 `"3h 5m"`、`"5d 2h"`、`"45m"`、`"0m"`
  - `formatUsage(used: number, total: number): string` → total===0 返回 `"0/0"`,否则 `"used/total"`
  - `parseQuota(raw: unknown): ModelQuota[]` → 解析 mmx JSON;`base_resp.status_code !== 0` 或缺 `model_remains` 抛 `Error`

- [ ] **Step 1: 写失败测试**

`app/src/core/quota.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  usedPct, usedStatus, formatDuration, formatUsage, parseQuota,
  USED_YELLOW_THRESHOLD, USED_RED_THRESHOLD,
} from './quota'

const SAMPLE = {
  model_remains: [
    {
      remains_time: 2700000,
      current_interval_total_count: 0,
      current_interval_usage_count: 0,
      model_name: 'general',
      current_interval_remaining_percent: 74,
    },
    {
      remains_time: 35100000,
      current_interval_total_count: 21,
      current_interval_usage_count: 14,
      model_name: 'video',
      current_interval_remaining_percent: 33,
    },
  ],
  base_resp: { status_code: 0, status_msg: 'success' },
}

it('thresholds', () => {
  expect(USED_YELLOW_THRESHOLD).toBe(50)
  expect(USED_RED_THRESHOLD).toBe(80)
})

it('usedPct = 100 - remaining', () => {
  expect(usedPct(74)).toBe(26)
  expect(usedPct(100)).toBe(0)
})

it('usedStatus green below 50', () => {
  expect(usedStatus(0)).toBe('green')
  expect(usedStatus(49)).toBe('green')
})

it('usedStatus yellow 50..80 inclusive', () => {
  expect(usedStatus(50)).toBe('yellow')
  expect(usedStatus(80)).toBe('yellow')
})

it('usedStatus red above 80', () => {
  expect(usedStatus(81)).toBe('red')
  expect(usedStatus(100)).toBe('red')
})

it('formatDuration', () => {
  expect(formatDuration((3 * 3600 + 5 * 60) * 1000)).toBe('3h 5m')
  expect(formatDuration((5 * 86400 + 2 * 3600) * 1000)).toBe('5d 2h')
  expect(formatDuration(45 * 60 * 1000)).toBe('45m')
  expect(formatDuration(0)).toBe('0m')
})

it('formatUsage zero total', () => {
  expect(formatUsage(0, 0)).toBe('0/0')
  expect(formatUsage(14, 21)).toBe('14/21')
})

it('parseQuota maps fields', () => {
  const q = parseQuota(SAMPLE)
  expect(q.map((m) => m.name)).toEqual(['general', 'video'])
  expect(q[0].intervalRemainingPct).toBe(74)
  expect(q[0].intervalResetMs).toBe(2700000)
  expect(q[1].intervalUsed).toBe(14)
  expect(q[1].intervalTotal).toBe(21)
})

it('parseQuota throws on bad status_code', () => {
  expect(() => parseQuota({ model_remains: [], base_resp: { status_code: 1 } })).toThrow()
})

it('parseQuota throws on missing model_remains', () => {
  expect(() => parseQuota({ base_resp: { status_code: 0 } })).toThrow()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd app && pnpm vitest run src/core/quota.test.ts`
Expected: FAIL(`Cannot find module './quota'`)

- [ ] **Step 3: 写实现**

`app/src/core/quota.ts`:

```ts
export type QuotaStatus = 'green' | 'yellow' | 'red'

export interface ModelQuota {
  name: string
  intervalRemainingPct: number
  intervalUsed: number
  intervalTotal: number
  intervalResetMs: number
}

export const USED_YELLOW_THRESHOLD = 50
export const USED_RED_THRESHOLD = 80

export function usedPct(remainingPct: number): number {
  return 100 - remainingPct
}

export function usedStatus(used: number): QuotaStatus {
  if (used <= USED_YELLOW_THRESHOLD - 1) return 'green'
  if (used <= USED_RED_THRESHOLD) return 'yellow'
  return 'red'
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

export function formatUsage(used: number, total: number): string {
  if (total === 0) return '0/0'
  return `${used}/${total}`
}

export function parseQuota(raw: unknown): ModelQuota[] {
  const obj = raw as any
  if (!obj || obj.base_resp?.status_code !== 0) {
    throw new Error(`mmx status_code=${obj?.base_resp?.status_code}`)
  }
  if (!Array.isArray(obj.model_remains)) {
    throw new Error("response missing 'model_remains'")
  }
  return obj.model_remains.map((m: any) => ({
    name: m.model_name,
    intervalRemainingPct: m.current_interval_remaining_percent,
    intervalUsed: m.current_interval_usage_count,
    intervalTotal: m.current_interval_total_count,
    intervalResetMs: m.remains_time,
  }))
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `cd app && pnpm vitest run src/core/quota.test.ts`
Expected: PASS(11 passed)

- [ ] **Step 5: Commit**

```bash
git add app/src/core/quota.ts app/src/core/quota.test.ts
git commit -m "feat: add core quota pure logic"
```

---

### Task 3: core/status-machine.ts — 会话状态机

**Files:**
- Create: `app/src/core/status-machine.ts`
- Test: `app/src/core/status-machine.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `type SessionState = 'busy' | 'waiting-persistent' | 'waiting-buffered' | 'completed'`
  - `type DisplayStatus = 'busy' | 'waiting' | 'error' | 'completed' | 'idle'`
  - `interface SessionEvent { sessionId: string; cwd: string; name: string; state: SessionState | 'error'; timestamp: number }`
  - `interface SessionView { sessionId: string; cwd: string; name: string; status: DisplayStatus; lastActivityMs: number }`
  - `const BUFFER_MS = 3000`、`const STALE_MS = 300000`、`const COMPLETED_TTL_MS = 10000`
  - `resolveSessions(events: SessionEvent[], now: number): SessionView[]` — 对每个 sessionId 取最新事件,应用 3 秒缓冲(waiting-buffered 且距今 ≥3s → idle)、completed TTL、stale 删除,产出每会话的 DisplayStatus + lastActivityMs(now − timestamp)
  - `mergeGlobalStatus(views: SessionView[]): DisplayStatus` — 优先级 error>waiting>busy>completed>idle;空数组返回 `'idle'`
  - `sortByPriority(views: SessionView[]): SessionView[]` — 按同一优先级排序(error/waiting 在前)

- [ ] **Step 1: 写失败测试**

`app/src/core/status-machine.test.ts`:

```ts
import { it, expect } from 'vitest'
import {
  resolveSessions, mergeGlobalStatus, sortByPriority,
  BUFFER_MS, STALE_MS, COMPLETED_TTL_MS,
  type SessionEvent,
} from './status-machine'

const ev = (over: Partial<SessionEvent>): SessionEvent => ({
  sessionId: 's1', cwd: 'C:\\p', name: 'sess', state: 'busy', timestamp: 1000, ...over,
})

it('constants', () => {
  expect(BUFFER_MS).toBe(3000)
  expect(STALE_MS).toBe(300000)
  expect(COMPLETED_TTL_MS).toBe(10000)
})

it('busy stays busy', () => {
  const v = resolveSessions([ev({ state: 'busy', timestamp: 1000 })], 1500)
  expect(v[0].status).toBe('busy')
})

it('waiting-buffered within 3s shows waiting', () => {
  const v = resolveSessions([ev({ state: 'waiting-buffered', timestamp: 1000 })], 1000 + 2000)
  expect(v[0].status).toBe('waiting')
})

it('waiting-buffered after 3s becomes idle', () => {
  const v = resolveSessions([ev({ state: 'waiting-buffered', timestamp: 1000 })], 1000 + BUFFER_MS)
  expect(v[0].status).toBe('idle')
})

it('waiting-persistent never times out', () => {
  const v = resolveSessions([ev({ state: 'waiting-persistent', timestamp: 1000 })], 1000 + 999999)
  expect(v[0].status).toBe('waiting')
})

it('error maps to error', () => {
  const v = resolveSessions([ev({ state: 'error', timestamp: 1000 })], 1500)
  expect(v[0].status).toBe('error')
})

it('completed within TTL shows completed, after TTL dropped', () => {
  const within = resolveSessions([ev({ state: 'completed', timestamp: 1000 })], 1000 + 5000)
  expect(within[0].status).toBe('completed')
  const after = resolveSessions([ev({ state: 'completed', timestamp: 1000 })], 1000 + COMPLETED_TTL_MS + 1)
  expect(after).toHaveLength(0)
})

it('stale session (>5min no activity) dropped', () => {
  const v = resolveSessions([ev({ state: 'busy', timestamp: 1000 })], 1000 + STALE_MS + 1)
  expect(v).toHaveLength(0)
})

it('latest event per session wins', () => {
  const v = resolveSessions([
    ev({ sessionId: 's1', state: 'busy', timestamp: 1000 }),
    ev({ sessionId: 's1', state: 'waiting-persistent', timestamp: 2000 }),
  ], 2500)
  expect(v).toHaveLength(1)
  expect(v[0].status).toBe('waiting')
})

it('mergeGlobalStatus priority', () => {
  expect(mergeGlobalStatus([])).toBe('idle')
  expect(mergeGlobalStatus([
    { sessionId: 'a', cwd: '', name: '', status: 'busy', lastActivityMs: 0 },
    { sessionId: 'b', cwd: '', name: '', status: 'waiting', lastActivityMs: 0 },
  ])).toBe('waiting')
  expect(mergeGlobalStatus([
    { sessionId: 'a', cwd: '', name: '', status: 'waiting', lastActivityMs: 0 },
    { sessionId: 'b', cwd: '', name: '', status: 'error', lastActivityMs: 0 },
  ])).toBe('error')
})

it('sortByPriority puts error/waiting first', () => {
  const sorted = sortByPriority([
    { sessionId: 'a', cwd: '', name: '', status: 'busy', lastActivityMs: 0 },
    { sessionId: 'b', cwd: '', name: '', status: 'waiting', lastActivityMs: 0 },
    { sessionId: 'c', cwd: '', name: '', status: 'error', lastActivityMs: 0 },
  ])
  expect(sorted.map((s) => s.status)).toEqual(['error', 'waiting', 'busy'])
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd app && pnpm vitest run src/core/status-machine.test.ts`
Expected: FAIL(`Cannot find module './status-machine'`)

- [ ] **Step 3: 写实现**

`app/src/core/status-machine.ts`:

```ts
export type SessionState = 'busy' | 'waiting-persistent' | 'waiting-buffered' | 'completed'
export type DisplayStatus = 'busy' | 'waiting' | 'error' | 'completed' | 'idle'

export interface SessionEvent {
  sessionId: string
  cwd: string
  name: string
  state: SessionState | 'error'
  timestamp: number
}

export interface SessionView {
  sessionId: string
  cwd: string
  name: string
  status: DisplayStatus
  lastActivityMs: number
}

export const BUFFER_MS = 3000
export const STALE_MS = 300000
export const COMPLETED_TTL_MS = 10000

const PRIORITY: Record<DisplayStatus, number> = {
  error: 0, waiting: 1, busy: 2, completed: 3, idle: 4,
}

function latestPerSession(events: SessionEvent[]): SessionEvent[] {
  const map = new Map<string, SessionEvent>()
  for (const e of events) {
    const prev = map.get(e.sessionId)
    if (!prev || e.timestamp >= prev.timestamp) map.set(e.sessionId, e)
  }
  return [...map.values()]
}

export function resolveSessions(events: SessionEvent[], now: number): SessionView[] {
  const out: SessionView[] = []
  for (const e of latestPerSession(events)) {
    const age = now - e.timestamp
    if (age > STALE_MS) continue

    let status: DisplayStatus
    switch (e.state) {
      case 'busy': status = 'busy'; break
      case 'error': status = 'error'; break
      case 'waiting-persistent': status = 'waiting'; break
      case 'waiting-buffered': status = age >= BUFFER_MS ? 'idle' : 'waiting'; break
      case 'completed':
        if (age > COMPLETED_TTL_MS) continue
        status = 'completed'; break
      default: status = 'idle'
    }
    out.push({ sessionId: e.sessionId, cwd: e.cwd, name: e.name, status, lastActivityMs: age })
  }
  return out
}

export function mergeGlobalStatus(views: SessionView[]): DisplayStatus {
  if (views.length === 0) return 'idle'
  return views.reduce<DisplayStatus>(
    (best, v) => (PRIORITY[v.status] < PRIORITY[best] ? v.status : best),
    'idle',
  )
}

export function sortByPriority(views: SessionView[]): SessionView[] {
  return [...views].sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status])
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `cd app && pnpm vitest run src/core/status-machine.test.ts`
Expected: PASS(11 passed)

- [ ] **Step 5: Commit**

```bash
git add app/src/core/status-machine.ts app/src/core/status-machine.test.ts
git commit -m "feat: add core session status machine with 3s buffer"
```

---

### Task 4: core/alerts.ts — 提醒 diff 逻辑

**Files:**
- Create: `app/src/core/alerts.ts`
- Test: `app/src/core/alerts.test.ts`

**Interfaces:**
- Consumes: `DisplayStatus`、`SessionView`(from status-machine)、`ModelQuota`、`usedPct`、`usedStatus`(from quota)
- Produces:
  - `interface Alert { kind: 'waiting' | 'quota'; title: string; body: string }`
  - `interface AlertSnapshot { waitingSessionIds: string[]; redModels: string[] }`
  - `snapshot(views: SessionView[], quotas: ModelQuota[]): AlertSnapshot` — 提取当前处于 waiting 的会话 id 集合、已用量为 red 的模型名集合
  - `diffAlerts(prev: AlertSnapshot | null, next: AlertSnapshot, views: SessionView[], quotas: ModelQuota[]): Alert[]` — 只对「新出现」的 waiting 会话和「新跨入 red」的模型产出 Alert(prev 为 null 时视为首轮,不产出,避免启动即轰炸)

- [ ] **Step 1: 写失败测试**

`app/src/core/alerts.test.ts`:

```ts
import { it, expect } from 'vitest'
import { snapshot, diffAlerts, type AlertSnapshot } from './alerts'
import type { SessionView } from './status-machine'
import type { ModelQuota } from './quota'

const view = (id: string, status: SessionView['status']): SessionView => ({
  sessionId: id, cwd: '', name: id, status, lastActivityMs: 0,
})
const quota = (name: string, remaining: number): ModelQuota => ({
  name, intervalRemainingPct: remaining, intervalUsed: 0, intervalTotal: 0, intervalResetMs: 0,
})

it('snapshot extracts waiting ids and red models', () => {
  const s = snapshot(
    [view('a', 'waiting'), view('b', 'busy')],
    [quota('video', 5), quota('general', 60)], // video 已用95->red, general 已用40->green
  )
  expect(s.waitingSessionIds).toEqual(['a'])
  expect(s.redModels).toEqual(['video'])
})

it('first round (prev null) emits nothing', () => {
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: ['video'] }
  expect(diffAlerts(null, next, [view('a', 'waiting')], [quota('video', 5)])).toEqual([])
})

it('new waiting session emits waiting alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  const alerts = diffAlerts(prev, next, [view('a', 'waiting')], [])
  expect(alerts).toHaveLength(1)
  expect(alerts[0].kind).toBe('waiting')
  expect(alerts[0].body).toContain('a')
})

it('already-waiting session does not re-alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: ['a'], redModels: [] }
  expect(diffAlerts(prev, next, [view('a', 'waiting')], [])).toEqual([])
})

it('new red model emits quota alert', () => {
  const prev: AlertSnapshot = { waitingSessionIds: [], redModels: [] }
  const next: AlertSnapshot = { waitingSessionIds: [], redModels: ['video'] }
  const alerts = diffAlerts(prev, next, [], [quota('video', 5)])
  expect(alerts).toHaveLength(1)
  expect(alerts[0].kind).toBe('quota')
  expect(alerts[0].body).toContain('video')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd app && pnpm vitest run src/core/alerts.test.ts`
Expected: FAIL(`Cannot find module './alerts'`)

- [ ] **Step 3: 写实现**

`app/src/core/alerts.ts`:

```ts
import type { SessionView } from './status-machine'
import { type ModelQuota, usedPct, usedStatus } from './quota'

export interface Alert {
  kind: 'waiting' | 'quota'
  title: string
  body: string
}

export interface AlertSnapshot {
  waitingSessionIds: string[]
  redModels: string[]
}

export function snapshot(views: SessionView[], quotas: ModelQuota[]): AlertSnapshot {
  return {
    waitingSessionIds: views.filter((v) => v.status === 'waiting').map((v) => v.sessionId),
    redModels: quotas.filter((q) => usedStatus(usedPct(q.intervalRemainingPct)) === 'red').map((q) => q.name),
  }
}

export function diffAlerts(
  prev: AlertSnapshot | null,
  next: AlertSnapshot,
  views: SessionView[],
  quotas: ModelQuota[],
): Alert[] {
  if (prev === null) return []
  const alerts: Alert[] = []

  for (const id of next.waitingSessionIds) {
    if (!prev.waitingSessionIds.includes(id)) {
      const v = views.find((x) => x.sessionId === id)
      alerts.push({
        kind: 'waiting',
        title: 'Claude 等待确认',
        body: `${v?.name ?? id} 正在等待你的确认`,
      })
    }
  }

  for (const name of next.redModels) {
    if (!prev.redModels.includes(name)) {
      const q = quotas.find((x) => x.name === name)
      const pct = q ? usedPct(q.intervalRemainingPct) : 0
      alerts.push({
        kind: 'quota',
        title: 'Token 即将用尽',
        body: `${name} 已用 ${pct}%`,
      })
    }
  }

  return alerts
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `cd app && pnpm vitest run src/core/alerts.test.ts`
Expected: PASS(5 passed)

- [ ] **Step 5: 全量 core 测试 + typecheck**

Run: `cd app && pnpm test && pnpm typecheck`
Expected: 全部 PASS(27 passed),typecheck 无错误。

- [ ] **Step 6: Commit**

```bash
git add app/src/core/alerts.ts app/src/core/alerts.test.ts
git commit -m "feat: add core alert diff logic"
```

---

### Task 5: 钩子脚本 + 安装器

**Files:**
- Create: `app/hooks/set-state.mjs`(跨平台 node 钩子脚本)
- Create: `app/src/main/hooks-installer.ts`
- Test: `app/src/main/hooks-installer.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `buildHooksConfig(scriptPath: string): object` — 生成要合并进 settings.json 的 `hooks` 段(UserPromptSubmit/PreToolUse/Stop/SessionEnd 各调用 `node <scriptPath> <state>`;PreToolUse 对 AskUserQuestion 走 waiting-persistent 由脚本内部按 stdin 的 tool_name 判定)
  - `mergeSettings(existing: object, hooksConfig: object): object` — 深合并,保留 existing 的所有其他键,只替换/新增 `hooks`
  - `installHooks(settingsPath: string, scriptPath: string, fs, now: number): void` — 读现有 settings、备份到 `settings.json.bak-<now>`、合并写回。fs 依赖注入(`{ readFileSync, writeFileSync, existsSync }`)便于测试。

> 钩子脚本 `set-state.mjs` 从 stdin 读 Claude Code 传入的 JSON(含 `session_id`、`cwd`、`hook_event_name`、`tool_name`),结合命令行传入的默认 state,决定最终写入的 state(PreToolUse + tool_name 属 AskUserQuestion/AskFollowupQuestion → `waiting-persistent`),写到 `~/.claude-manager/sessions/<session_id>.json`。此脚本为 IO,靠 Task 9 端到端手测验证;本任务只单测纯逻辑(build/merge)与 installHooks 的 fs 注入。

- [ ] **Step 1: 写失败测试**

`app/src/main/hooks-installer.test.ts`:

```ts
import { it, expect } from 'vitest'
import { buildHooksConfig, mergeSettings, installHooks } from './hooks-installer'

it('buildHooksConfig references script path and events', () => {
  const cfg = buildHooksConfig('/x/set-state.mjs') as any
  expect(JSON.stringify(cfg)).toContain('/x/set-state.mjs')
  expect(cfg.hooks.UserPromptSubmit).toBeDefined()
  expect(cfg.hooks.PreToolUse).toBeDefined()
  expect(cfg.hooks.Stop).toBeDefined()
})

it('mergeSettings preserves existing keys, replaces hooks', () => {
  const existing = { env: { A: '1' }, permissions: { allow: [] }, hooks: { old: true } }
  const merged = mergeSettings(existing, { hooks: { UserPromptSubmit: [] } }) as any
  expect(merged.env).toEqual({ A: '1' })
  expect(merged.permissions).toEqual({ allow: [] })
  expect(merged.hooks).toEqual({ UserPromptSubmit: [] })
  expect(merged.hooks.old).toBeUndefined()
})

it('installHooks backs up then writes merged', () => {
  const files: Record<string, string> = {
    '/s/settings.json': JSON.stringify({ env: { A: '1' } }),
  }
  const writes: Record<string, string> = {}
  const fs = {
    existsSync: (p: string) => p in files,
    readFileSync: (p: string) => files[p],
    writeFileSync: (p: string, c: string) => { writes[p] = c },
  }
  installHooks('/s/settings.json', '/x/set-state.mjs', fs as any, 999)
  expect(writes['/s/settings.json.bak-999']).toBe(JSON.stringify({ env: { A: '1' } }))
  const written = JSON.parse(writes['/s/settings.json'])
  expect(written.env).toEqual({ A: '1' })
  expect(written.hooks.UserPromptSubmit).toBeDefined()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd app && pnpm vitest run src/main/hooks-installer.test.ts`
Expected: FAIL(`Cannot find module './hooks-installer'`)

- [ ] **Step 3: 写钩子脚本**

`app/hooks/set-state.mjs`:

```js
#!/usr/bin/env node
// 由 Claude Code 生命周期钩子调用。用法: node set-state.mjs <defaultState>
// stdin 是 Claude Code 传入的 JSON(session_id, cwd, hook_event_name, tool_name)。
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const ASK_TOOLS = new Set(['AskUserQuestion', 'AskFollowupQuestion'])

function readStdin() {
  try {
    return require('node:fs').readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

const defaultState = process.argv[2] ?? 'busy'
let payload = {}
try { payload = JSON.parse(readStdin() || '{}') } catch { payload = {} }

let state = defaultState
if (payload.hook_event_name === 'PreToolUse' && ASK_TOOLS.has(payload.tool_name)) {
  state = 'waiting-persistent'
}

const sessionId = payload.session_id || 'unknown'
const dir = join(homedir(), '.claude-manager', 'sessions')
mkdirSync(dir, { recursive: true })
writeFileSync(
  join(dir, `${sessionId}.json`),
  JSON.stringify({
    sessionId,
    cwd: payload.cwd || '',
    name: payload.cwd ? payload.cwd.split(/[\\/]/).pop() : sessionId,
    state,
    timestamp: Date.now(),
  }),
)
```

- [ ] **Step 4: 写安装器实现**

`app/src/main/hooks-installer.ts`:

```ts
export interface FsLike {
  existsSync(p: string): boolean
  readFileSync(p: string, enc?: string): string
  writeFileSync(p: string, data: string): void
}

const EVENTS_DEFAULT_STATE: Record<string, string> = {
  UserPromptSubmit: 'busy',
  PreToolUse: 'busy',
  Stop: 'waiting-buffered',
  SessionEnd: 'completed',
}

export function buildHooksConfig(scriptPath: string): object {
  const hooks: Record<string, unknown> = {}
  for (const [event, state] of Object.entries(EVENTS_DEFAULT_STATE)) {
    hooks[event] = [
      {
        hooks: [
          { type: 'command', command: `node "${scriptPath}" ${state}` },
        ],
      },
    ]
  }
  return { hooks }
}

export function mergeSettings(existing: object, hooksConfig: object): object {
  return { ...existing, ...hooksConfig }
}

export function installHooks(
  settingsPath: string,
  scriptPath: string,
  fs: FsLike,
  now: number,
): void {
  const existing = fs.existsSync(settingsPath)
    ? JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
    : {}
  if (fs.existsSync(settingsPath)) {
    fs.writeFileSync(`${settingsPath}.bak-${now}`, fs.readFileSync(settingsPath, 'utf8'))
  }
  const merged = mergeSettings(existing, buildHooksConfig(scriptPath))
  fs.writeFileSync(settingsPath, JSON.stringify(merged, null, 2))
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `cd app && pnpm vitest run src/main/hooks-installer.test.ts`
Expected: PASS(3 passed)

- [ ] **Step 6: Commit**

```bash
git add app/hooks/set-state.mjs app/src/main/hooks-installer.ts app/src/main/hooks-installer.test.ts
git commit -m "feat: add cross-platform hook script and settings installer"
```

---

### Task 6: Electron 主进程 + 采集器 + IPC + preload

**Files:**
- Create: `app/src/main/main.ts`
- Create: `app/src/main/quota-poller.ts`
- Create: `app/src/main/status-watcher.ts`
- Create: `app/src/preload.ts`
- Modify: `app/package.json`(加 electron 依赖、`dev`/`build` 脚本、`main` 入口)

**Interfaces:**
- Consumes: `parseQuota`、`ModelQuota`(quota.ts);`resolveSessions`、`SessionEvent`、`SessionView`(status-machine.ts)
- Produces:
  - `quota-poller.ts`:`class QuotaPoller { start(onData: (q: ModelQuota[] | { error: string }) => void): void; stop(): void }` — 定时 spawn mmx,解析,推送;失败推 `{error}`
  - `status-watcher.ts`:`class StatusWatcher { start(onData: (views: SessionView[]) => void): void; stop(): void }` — 每秒读 `~/.claude-manager/sessions/*.json` → `SessionEvent[]` → `resolveSessions(events, Date.now())`
  - `preload.ts`:通过 `contextBridge.exposeInMainWorld('claudeManager', { onQuota, onSessions })` 暴露只读订阅
  - IPC 频道:`'quota:update'`、`'sessions:update'`

> 主进程/采集器/IPC 是 IO 与 Electron 集成,不做单测(遵循 spec:重度靠手动端到端)。本任务交付物靠 Task 9 端到端验证;此处只保证 typecheck 通过 + 应用能启动。

- [ ] **Step 1: 加 Electron 依赖与脚本**

修改 `app/package.json`,加入(合并进现有 devDependencies 和 scripts,新增 main 字段):

```json
{
  "main": "dist/main/main.js",
  "scripts": {
    "dev": "electron .",
    "build": "tsc"
  },
  "devDependencies": {
    "electron": "^33.0.0"
  }
}
```

Run: `cd app && pnpm install`
Expected: electron 安装成功。

- [ ] **Step 2: 写 quota-poller**

`app/src/main/quota-poller.ts`:

```ts
import { execFile } from 'node:child_process'
import { parseQuota, type ModelQuota } from '../core/quota.js'

const MMX_ARGS = ['quota', 'show', '--output', 'json']

export class QuotaPoller {
  private timer: NodeJS.Timeout | null = null
  private lastGood: ModelQuota[] | null = null

  start(onData: (q: ModelQuota[] | { error: string; lastGood: ModelQuota[] | null }) => void): void {
    const tick = () => {
      const exe = process.platform === 'win32' ? 'mmx.cmd' : 'mmx'
      execFile(exe, MMX_ARGS, { timeout: 60000, shell: process.platform === 'win32' }, (err, stdout) => {
        if (err) { onData({ error: String(err), lastGood: this.lastGood }); return }
        try {
          const q = parseQuota(JSON.parse(stdout))
          this.lastGood = q
          onData(q)
        } catch (e) {
          onData({ error: String(e), lastGood: this.lastGood })
        }
      })
    }
    tick()
    this.timer = setInterval(tick, 60000)
  }

  stop(): void { if (this.timer) clearInterval(this.timer) }
}
```

- [ ] **Step 3: 写 status-watcher**

`app/src/main/status-watcher.ts`:

```ts
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveSessions, type SessionEvent, type SessionView } from '../core/status-machine.js'

const DIR = join(homedir(), '.claude-manager', 'sessions')

export class StatusWatcher {
  private timer: NodeJS.Timeout | null = null

  private read(): SessionEvent[] {
    let files: string[]
    try { files = readdirSync(DIR).filter((f) => f.endsWith('.json')) } catch { return [] }
    const events: SessionEvent[] = []
    for (const f of files) {
      try { events.push(JSON.parse(readFileSync(join(DIR, f), 'utf8'))) } catch { /* skip bad file */ }
    }
    return events
  }

  start(onData: (views: SessionView[]) => void): void {
    const tick = () => onData(resolveSessions(this.read(), Date.now()))
    tick()
    this.timer = setInterval(tick, 1000)
  }

  stop(): void { if (this.timer) clearInterval(this.timer) }
}
```

- [ ] **Step 4: 写 preload**

`app/src/preload.ts`:

```ts
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('claudeManager', {
  onQuota: (cb: (data: unknown) => void) =>
    ipcRenderer.on('quota:update', (_e, data) => cb(data)),
  onSessions: (cb: (data: unknown) => void) =>
    ipcRenderer.on('sessions:update', (_e, data) => cb(data)),
})
```

- [ ] **Step 5: 写 main（窗口 + 采集器接线,托盘/通知留待 Task 7/8）**

`app/src/main/main.ts`:

```ts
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
```

- [ ] **Step 6: typecheck**

Run: `cd app && pnpm typecheck`
Expected: 无错误(渲染层 index.html 尚未建,loadFile 运行期才失败,typecheck 不检查)。

- [ ] **Step 7: Commit**

```bash
git add app/package.json app/pnpm-lock.yaml app/src/main/main.ts app/src/main/quota-poller.ts app/src/main/status-watcher.ts app/src/preload.ts
git commit -m "feat: add Electron main process, pollers, and preload bridge"
```

---

### Task 7: 托盘(常亮变色) + 窗口生命周期

**Files:**
- Create: `app/src/main/tray.ts`
- Modify: `app/src/main/main.ts`(接入托盘、拦截关窗、菜单)

**Interfaces:**
- Consumes: `mergeGlobalStatus`、`SessionView`、`DisplayStatus`(status-machine.ts);`installHooks`(hooks-installer.ts)
- Produces:
  - `tray.ts`:`class AppTray { constructor(onToggleWindow, onSetupHooks, onQuit); update(status: DisplayStatus, sessionCount: number, updatedAt: string): void }` — 根据 status 换常亮彩色图标(红/黄/绿/蓝/灰),更新 tooltip,构建菜单
  - 颜色图标用运行期生成的纯色圆点(`nativeImage` from 16x16 PNG data URL,每色一个),避免外部资源依赖

> 托盘是 Electron 集成,不单测。颜色映射逻辑若要单测可抽 `colorFor(status): string`,但优先靠 Task 9 手测看到变色。

- [ ] **Step 1: 写 tray**

`app/src/main/tray.ts`:

```ts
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
  ) {
    this.tray = new Tray(dotIcon(COLOR.idle))
    this.update('idle', 0, '--')
  }

  update(status: DisplayStatus, sessionCount: number, updatedAt: string): void {
    this.tray.setImage(dotIcon(COLOR[status]))
    this.tray.setToolTip(`Claude Manager · ${status} · ${sessionCount} 会话 · ${updatedAt}`)
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示 / 隐藏窗口', click: this.onToggleWindow },
      { label: '安装钩子 (Setup Hooks)', click: this.onSetupHooks },
      { type: 'separator' },
      { label: '退出', click: this.onQuit },
    ]))
  }
}
```

- [ ] **Step 2: 接入 main（关窗隐藏、托盘驱动、Setup Hooks 接线）**

在 `app/src/main/main.ts` 中,替换 `app.whenReady().then(...)` 块为:

```ts
import { app, BrowserWindow, ipcMain } from 'electron'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import * as fs from 'node:fs'
import { QuotaPoller } from './quota-poller.js'
import { StatusWatcher } from './status-watcher.js'
import { AppTray } from './tray.js'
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
      preload: join(__dirname, '../preload.js'),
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
  installHooks(settingsPath, scriptPath, fs, Date.now())
}

app.whenReady().then(() => {
  createWindow()
  tray = new AppTray(toggleWindow, setupHooks, () => { quitting = true; app.quit() })

  const quotaPoller = new QuotaPoller()
  const statusWatcher = new StatusWatcher()
  quotaPoller.start((data) => win?.webContents.send('quota:update', data))
  statusWatcher.start((views) => {
    win?.webContents.send('sessions:update', views)
    const now = new Date().toLocaleTimeString()
    tray?.update(mergeGlobalStatus(views), views.length, now)
  })

  app.on('window-all-closed', () => { /* 常驻:托盘保持 */ })
})
```

- [ ] **Step 3: typecheck**

Run: `cd app && pnpm typecheck`
Expected: 无错误。

- [ ] **Step 4: Commit**

```bash
git add app/src/main/tray.ts app/src/main/main.ts
git commit -m "feat: add always-on colored tray and window lifecycle"
```

---

### Task 8: 系统通知(notifier)

**Files:**
- Create: `app/src/main/notifier.ts`
- Modify: `app/src/main/main.ts`(接入 notifier)

**Interfaces:**
- Consumes: `snapshot`、`diffAlerts`、`AlertSnapshot`(alerts.ts);`SessionView`(status-machine.ts);`ModelQuota`(quota.ts);Electron `Notification`
- Produces:
  - `notifier.ts`:`class Notifier { push(views: SessionView[], quotas: ModelQuota[]): void }` — 维护上一轮 `AlertSnapshot`,调 `diffAlerts` 得新提醒,用 Electron `Notification` 弹出

- [ ] **Step 1: 写 notifier**

`app/src/main/notifier.ts`:

```ts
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
```

- [ ] **Step 2: 接入 main**

在 `app/src/main/main.ts` 中:(a) 顶部加 `import { Notifier } from './notifier.js'`;(b) 在 `app.whenReady` 内新增 `const notifier = new Notifier()` 和保存最近配额的变量,并在两个采集回调里调用 notifier。替换采集接线为:

```ts
  const quotaPoller = new QuotaPoller()
  const statusWatcher = new StatusWatcher()
  const notifier = new Notifier()
  let lastQuotas: import('../core/quota.js').ModelQuota[] = []
  let lastViews: import('../core/status-machine.js').SessionView[] = []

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
```

- [ ] **Step 3: typecheck**

Run: `cd app && pnpm typecheck`
Expected: 无错误。

- [ ] **Step 4: Commit**

```bash
git add app/src/main/notifier.ts app/src/main/main.ts
git commit -m "feat: add system notifications for waiting sessions and quota alerts"
```

---

### Task 9: 渲染 UI(深色仪表盘) + 端到端验证 + README

**Files:**
- Create: `app/renderer/index.html`(基于已确认的原型)
- Create: `app/renderer/app.ts`(订阅 IPC,渲染两个面板)
- Create: `app/README.md`

**Interfaces:**
- Consumes: `window.claudeManager.onQuota` / `.onSessions`(preload);数据形状 = `ModelQuota[] | {error}` 与 `SessionView[]`
- Produces: 无(终端交付物)

> 原型样式已在 `docs/superpowers/specs/prototype-claude-manager.html` 确认(深色、上下分区、状态色光带、token 三色进度条)。本任务把原型的静态 HTML/CSS 移植为 `renderer/index.html`,并用 `app.ts` 接真实 IPC 数据动态渲染。

- [ ] **Step 1: 移植原型为 index.html**

把 `docs/superpowers/specs/prototype-claude-manager.html` 的 `<style>` 和结构骨架复制到 `app/renderer/index.html`,去掉写死的会话/配额行(保留空的 `.sessions` 容器和 `.quota` 容器,给定 `id="sessions"`、`id="quota"`、`id="global-status"`、`id="updated-at"`、`id="session-count"`),在 `</body>` 前加 `<script type="module" src="./app.js"></script>`。(完整样式见原型文件,逐段复制。)

- [ ] **Step 2: 写渲染逻辑**

`app/renderer/app.ts`:

```ts
type QuotaStatus = 'green' | 'yellow' | 'red'
interface ModelQuota {
  name: string; intervalRemainingPct: number
  intervalUsed: number; intervalTotal: number; intervalResetMs: number
}
interface SessionView {
  sessionId: string; cwd: string; name: string
  status: 'busy' | 'waiting' | 'error' | 'completed' | 'idle'; lastActivityMs: number
}
declare global {
  interface Window {
    claudeManager: {
      onQuota: (cb: (d: ModelQuota[] | { error: string }) => void) => void
      onSessions: (cb: (d: SessionView[]) => void) => void
    }
  }
}

const NAME_ZH: Record<string, string> = { general: '通用', video: '视频', image: '图像' }
const STATUS_ZH: Record<SessionView['status'], string> = {
  busy: '工作中', waiting: '等待确认', error: '出错', completed: '已完成', idle: '空闲',
}

function usedPct(remaining: number): number { return 100 - remaining }
function usedStatus(u: number): QuotaStatus { return u <= 49 ? 'green' : u <= 80 ? 'yellow' : 'red' }
function fmtDur(ms: number): string {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`
}
function fmtUsage(u: number, t: number): string { return t === 0 ? '0/0' : `${u}/${t}` }

function renderSessions(views: SessionView[]): void {
  const el = document.getElementById('sessions')!
  document.getElementById('session-count')!.textContent = `${views.length} 个活跃`
  if (views.length === 0) {
    el.innerHTML = '<div class="empty">未检测到会话(是否已安装钩子?)</div>'
    return
  }
  el.innerHTML = views.map((v) => `
    <div class="session s-${v.status}">
      <div class="stripe"></div>
      <div class="s-info">
        <div class="s-name">${v.name}</div>
        <div class="s-cwd">${v.cwd}</div>
      </div>
      <span class="badge b-${v.status}"><span class="dot"></span>${STATUS_ZH[v.status]}</span>
      <div class="s-idle-time"><span class="label">活动</span>${fmtDur(v.lastActivityMs)}前</div>
    </div>`).join('')
}

function renderQuota(data: ModelQuota[] | { error: string }): void {
  const el = document.getElementById('quota')!
  if (!Array.isArray(data)) {
    el.innerHTML = `<div class="empty">⚠ 数据过期 / 获取失败</div>`
    return
  }
  el.innerHTML = data.map((q) => {
    const u = usedPct(q.intervalRemainingPct), st = usedStatus(u)
    const fill = st === 'green' ? 'f-green' : st === 'yellow' ? 'f-yellow' : 'f-red'
    const pc = st === 'green' ? 'p-green' : st === 'yellow' ? 'p-yellow' : 'p-red'
    return `
    <div class="qrow">
      <div class="q-model">${NAME_ZH[q.name] ?? q.name}<span class="sub">${q.name}</span></div>
      <div class="bar-wrap">
        <div class="bar"><div class="bar-fill ${fill}" style="width:${u}%"></div></div>
        <span class="bar-pct ${pc}">已用 ${u}%</span>
      </div>
      <div class="q-usage"><span class="label">区间用量</span>${fmtUsage(q.intervalUsed, q.intervalTotal)}</div>
      <div class="q-reset"><span class="label">重置</span><span class="val">${fmtDur(q.intervalResetMs)}</span></div>
    </div>`
  }).join('')
  document.getElementById('updated-at')!.textContent = new Date().toLocaleTimeString()
}

window.claudeManager.onSessions(renderSessions)
window.claudeManager.onQuota(renderQuota)
```

- [ ] **Step 3: 构建并端到端手动验证**

Run: `cd app && pnpm build`
Expected: `dist/` 生成 main/preload/renderer 的 JS,无 tsc 错误。

Run: `cd app && pnpm dev`
手动检查(逐条确认):
- 窗口打开,深色仪表盘,上 Claude 会话、下 Token Plan 两个面板。
- Token Plan 面板显示真实 mmx 数据(通用/视频等,进度条按已用量三色),或在 mmx 不可用时显示「数据过期/获取失败」。
- 托盘出现彩色圆点;当前无会话数据时为灰色。
- 点托盘「安装钩子」→ 检查 `~/.claude/settings.json` 已合并 `hooks` 段且原有 env/permissions 完好,且生成了 `settings.json.bak-<数字>`。
- 关窗口不退出(隐藏到托盘),点托盘「显示/隐藏窗口」能切回。
- (可选)装钩子后在另一个终端用 Claude Code 跑一次,看会话面板出现条目、托盘变色;触发一次 AskUserQuestion 看是否弹「等待确认」通知。
- 点托盘「退出」→ 应用真正退出。

- [ ] **Step 4: 写 README**

`app/README.md`:

```markdown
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
```

- [ ] **Step 5: Commit**

```bash
git add app/renderer/index.html app/renderer/app.ts app/README.md
git commit -m "feat: add dark dashboard renderer and wire live data + README"
```

---

## Self-Review

**1. Spec coverage：**
- Electron 双进程 + core 纯逻辑 → Task 1/2/3/4/6 ✓
- Token Plan 采集(mmx、60s、容错、已用量三色) → quota.ts(Task 2)+ quota-poller(Task 6)+ UI(Task 9) ✓
- Claude 状态钩子上报 + 自建目录 → hook 脚本 + installer(Task 5) ✓
- 状态机 3 秒缓冲、两种黄灯、优先级合并、自愈清理 → status-machine.ts(Task 3) ✓
- 托盘常亮变色 + 关窗不退出 + 菜单 → tray + main(Task 7) ✓
- 两种提醒(等权限、token 快用完)+ diff 防轰炸 → alerts.ts(Task 4)+ notifier(Task 8) ✓
- 深色仪表盘上下分区 UI(原型) → Task 9 ✓
- settings.json 备份/合并不覆盖 → installer(Task 5)+ 手测(Task 9) ✓
- 错误处理(mmx 失败保留上次、坏 JSON 跳过、钩子未装引导) → quota-poller/status-watcher(Task 6)+ UI empty 态(Task 9) ✓
- 测试重点在 core → Task 2/3/4 全单测;IO/Electron 手测 → Task 9 ✓
- 非目标(硬件/网络/历史图表/todos/删 Python) → 计划未包含 ✓

**2. Placeholder scan：** 无 TBD/TODO;每个代码步骤含完整代码;每个测试步骤含完整断言。Task 9 Step 1 引用原型文件逐段复制(样式完整存在于已提交的原型),非占位。✓

**3. Type consistency：**
- `ModelQuota` 字段(name, intervalRemainingPct, intervalUsed, intervalTotal, intervalResetMs)在 quota.ts 定义,alerts.ts / poller / UI 一致引用 ✓
- `SessionView`(sessionId, cwd, name, status, lastActivityMs)、`SessionEvent`、`DisplayStatus` 在 status-machine.ts 定义,watcher / alerts / notifier / tray / UI 一致 ✓
- `usedPct`/`usedStatus`/`formatDuration`/`formatUsage`/`parseQuota` 签名跨任务一致;UI(Task 9)为渲染进程独立重实现同名纯函数(因渲染进程不能 import 主进程/core 模块,属有意为之,逻辑与 core 对齐)✓
- `installHooks(settingsPath, scriptPath, fs, now)`、`buildHooksConfig(scriptPath)`、`mergeSettings(existing, hooksConfig)` 定义与调用一致 ✓
- `mergeGlobalStatus`、`resolveSessions`、`snapshot`、`diffAlerts` 签名跨任务一致 ✓
