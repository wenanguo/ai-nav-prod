# quota_monitor

实时监控 minimax（MiniMax）token plan 各模型的剩余流量。

## 依赖

- Python 3.10+
- `rich`（由 `uv` 管理，见下）
- 本地已安装并登录 `mmx-cli`（数据源）

用 [uv](https://docs.astral.sh/uv/) 管理依赖：

    uv sync

## 运行

    uv run python -m quota_monitor

或用已注册的入口命令：

    uv run quota-monitor

常驻刷新（默认每 60s），`Ctrl-C` 退出。

## 阈值

界面展示**已用**百分比。颜色按已用量分三档：已用 <50% 绿、50–80% 黄、>80% 红。

## 架构

- `fetcher.py` — 调用 `mmx quota show --output json` 并解析成 `ModelQuota`
- `model.py` — 数据模型与阈值/状态逻辑
- `renderer.py` — `rich` 终端表格
- `__main__.py` — 取数→渲染→睡眠 循环 + 容错

将来接墨水屏/红绿灯：新增一个渲染器消费 `list[ModelQuota]`，`fetcher`/`model` 不动。

## 测试

    uv run pytest -q