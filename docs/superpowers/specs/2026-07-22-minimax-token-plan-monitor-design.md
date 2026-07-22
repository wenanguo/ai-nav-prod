# minimax Token Plan 配额监控 —— 设计文档

日期：2026-07-22

## 目标

做一个监控界面，实时查看 minimax（MiniMax）token plan 各模型的剩余流量。第一步做**终端展示**，长期方向是把同一份数据接到外接硬件（墨水屏、红绿灯指示灯）。

## 数据源

本地已安装 `mmx-cli`。命令：

```
mmx quota show --output json
```

返回结构（真实样例）：

```json
{
  "model_remains": [
    {
      "start_time": 1784685600000,
      "end_time": 1784703600000,
      "remains_time": 11134352,
      "current_interval_total_count": 0,
      "current_interval_usage_count": 0,
      "model_name": "general",
      "current_weekly_total_count": 0,
      "current_weekly_usage_count": 0,
      "weekly_start_time": 1784476800000,
      "weekly_end_time": 1785081600000,
      "weekly_remains_time": 389134352,
      "current_interval_status": 1,
      "current_interval_remaining_percent": 98,
      "current_weekly_status": 3,
      "current_weekly_remaining_percent": 100
    }
  ],
  "base_resp": { "status_code": 0, "status_msg": "success" }
}
```

## 需求确认要点

- **形态**：第一步终端展示（Python + `rich`），常驻自动刷新（类似 `top`）。
- **展示字段**：区间剩余百分比、周剩余百分比、用量计数、重置倒计时，全都要。
- **总体状态**：只看「区间剩余百分比」定颜色；周剩余百分比作参考数字。
- **阈值着色**：绿 / 黄 / 红三档。
- **长期方向**：以后同一份数据接墨水屏 / 红绿灯，需要「加渲染器」的接缝。

## 架构

采用**分层核心 + 可插拔渲染器**。核心判断：把「取数据」和「渲染显示」拆开，同一份配额数据现在喂终端、将来喂硬件，核心不重写。

```
quota_monitor/
├── __init__.py
├── fetcher.py      # 取数层:调用 mmx,解析成 ModelQuota 对象
├── model.py        # 数据模型:ModelQuota dataclass + 阈值/状态逻辑
├── renderer.py     # 渲染层:rich Live 表格
└── __main__.py     # 入口:取数→渲染→睡眠 循环 + 容错
```

**数据流**：`__main__` 循环 → `fetcher.fetch()` 跑 `mmx quota show --output json` → 解析成 `list[ModelQuota]` → `renderer.render(quotas)` 画表 → sleep(刷新间隔) → 重复。

**关键接缝**：`fetcher` 和 `model` 完全不知道「显示」的存在。将来接墨水屏/红绿灯，只需新写 `eink_renderer.py` / `led_renderer.py`，消费同一份 `list[ModelQuota]`，前两层一行不改。

将来若硬件跑在独立设备（如树莓派联网轮询），可从本方案演进为「取数守护进程 + 独立消费端」，但现在不做（避免过早引入 IPC）。

## 数据模型（model.py）

### ModelQuota dataclass

从每个 `model_remains` 项解析：

| 字段 | 来源 | 说明 |
|------|------|------|
| `name` | `model_name` | 如 general、video |
| `interval_remaining_pct` | `current_interval_remaining_percent` | 区间剩余% —— 总体状态只看它 |
| `weekly_remaining_pct` | `current_weekly_remaining_percent` | 周剩余%（参考数字） |
| `interval_used` / `interval_total` | `current_interval_usage_count` / `current_interval_total_count` | 区间用量计数 |
| `weekly_used` / `weekly_total` | `current_weekly_usage_count` / `current_weekly_total_count` | 周用量计数 |
| `interval_reset_ms` | `remains_time` | 距区间重置的毫秒数 |
| `weekly_reset_ms` | `weekly_remains_time` | 距周重置的毫秒数 |

### 阈值 / 状态逻辑（独立，将来红绿灯复用）

```python
class Status(Enum):
    GREEN  = "green"   # interval_remaining_pct > 50
    YELLOW = "yellow"  # 20 <= pct <= 50
    RED    = "red"     # pct < 20

GREEN_THRESHOLD = 50
RED_THRESHOLD = 20

def status_of(pct: int) -> Status: ...
```

阈值抽成模块级常量，一处可改。

### 辅助函数

- `format_duration(ms) -> str`：把毫秒转成人读的 `"3h 42m"` / `"5d 2h"`。

### 边界情况

- `total_count` 为 0（如 general 模型）时，用量显示 `0/0` 或 `—`，不做除法（避免除零）。

## 终端渲染（renderer.py）

用 `rich` 画 Live 表格，每个模型一行：

```
 MiniMax Token Plan 配额监控          刷新于 10:32:15  (每 60s)

 模型      区间剩余              周剩余     区间用量   周用量   区间重置   周重置
 general   ███████████░  98% 🟢  100% 🟢    0/0       0/0     3h 5m     5d 2h
 video     ████████████ 100% 🟢  100% 🟢    3/3       21/21   12h 5m    5d 2h
```

- **区间剩余** 列：彩色进度条（绿/黄/红按阈值），带百分比。视觉重点。
- **周剩余** 列：百分比 + 小色点（同阈值着色，纯参考）。
- 用量列：`used/total`，total 为 0 时显示 `0/0`。
- 重置列：`format_duration` 的人读倒计时。
- 顶部标题栏：上次刷新时间 + 刷新间隔。

## 刷新

`rich.live.Live` 常驻，默认间隔 **60s**（抽成常量，可改）。每轮重新 fetch 并重绘，不闪屏。

## 容错（长期挂屏必须稳）

- `mmx` 调用失败 / 超时 / 返回非零 / JSON 解析失败 → 不崩溃，继续显示**上一次成功的数据**，标题栏加醒目提示「⚠ 数据过期，上次成功 HH:MM:SS」。
- 首次就失败（还没有 good 数据）→ 显示错误面板 + mmx 报错信息，继续重试。
- `Ctrl-C` 干净退出。

## 测试

- `fetcher` 的解析、`status_of`、`format_duration` 用固定样例 JSON（本文档中的真实输出）跑单元测试。
- 渲染层不强测（靠肉眼验证）。

## 运行方式

```
python -m quota_monitor
```

依赖：仅 `rich`。

## 非目标（YAGNI）

- 不做墨水屏 / 红绿灯硬件渲染器（本期只留接缝）。
- 不做取数守护进程 / IPC / 网络轮询。
- 不做告警通知（邮件/webhook）。
- 不做历史趋势记录 / 存储。
- 不做 `--once` 一次性模式（本期只做常驻刷新）。
