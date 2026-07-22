# minimax Token Plan 配额监控 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 一个常驻终端程序，实时展示 minimax（MiniMax）token plan 各模型的剩余流量。

**Architecture:** 分层核心 + 可插拔渲染器。`fetcher` 调用 `mmx quota show --output json` 并解析成 `ModelQuota` 对象；`model` 定义数据结构与阈值/状态逻辑；`renderer` 用 `rich` 画 Live 表格；`__main__` 跑「取数→渲染→睡眠」循环并容错。取数层与数据模型不知道显示的存在，将来接墨水屏/红绿灯只需新增渲染器。

**Tech Stack:** Python 3.14、`rich`（终端渲染）、`pytest`（测试）、`mmx-cli`（数据源，已安装）。

## Global Constraints

- 包目录：`quota_monitor/`，位于仓库根 `D:\project\ai-nav-prod`。
- 测试目录：`tests/`，用 `pytest`。
- 运行时依赖仅 `rich`；测试依赖 `pytest`。
- 数据源命令固定为：`mmx quota show --output json`。
- 阈值常量：`GREEN_THRESHOLD = 50`、`RED_THRESHOLD = 20`；状态判定 >50 绿、20–50 黄、<20 红，只看区间剩余百分比。
- 默认刷新间隔 `DEFAULT_REFRESH_SECONDS = 60`。
- 取数层/数据模型不得 import 任何渲染代码（保持接缝干净）。

---

### Task 1: 项目骨架与依赖

**Files:**
- Create: `quota_monitor/__init__.py`
- Create: `requirements.txt`
- Create: `tests/__init__.py`
- Create: `pytest.ini`

**Interfaces:**
- Consumes: 无
- Produces: 可导入的 `quota_monitor` 包；`pytest` 可运行。

- [ ] **Step 1: 安装 pytest**

Run: `python -m pip install pytest`
Expected: 成功安装（`Successfully installed pytest-...`）。

- [ ] **Step 2: 创建包与测试目录文件**

`quota_monitor/__init__.py`（空文件即可）：

```python
```

`tests/__init__.py`（空文件即可）：

```python
```

`requirements.txt`：

```
rich
```

`pytest.ini`：

```ini
[pytest]
testpaths = tests
```

- [ ] **Step 3: 验证包可导入、pytest 可运行**

Run: `python -c "import quota_monitor; print('ok')"`
Expected: 输出 `ok`

Run: `python -m pytest -q`
Expected: `no tests ran`（退出码 5，正常，因为还没测试）

- [ ] **Step 4: Commit**

```bash
git add quota_monitor/__init__.py tests/__init__.py requirements.txt pytest.ini
git commit -m "chore: scaffold quota_monitor package"
```

---

### Task 2: 数据模型与阈值逻辑（model.py）

**Files:**
- Create: `quota_monitor/model.py`
- Test: `tests/test_model.py`

**Interfaces:**
- Consumes: 无
- Produces:
  - `class Status(Enum)`：成员 `GREEN`、`YELLOW`、`RED`，值分别为 `"green"`、`"yellow"`、`"red"`。
  - `GREEN_THRESHOLD = 50`、`RED_THRESHOLD = 20`（模块级常量）。
  - `status_of(pct: int) -> Status`
  - `format_duration(ms: int) -> str`：返回如 `"3h 5m"`、`"5d 2h"`、`"0m"`。
  - `@dataclass ModelQuota`，字段：`name: str`、`interval_remaining_pct: int`、`weekly_remaining_pct: int`、`interval_used: int`、`interval_total: int`、`weekly_used: int`、`weekly_total: int`、`interval_reset_ms: int`、`weekly_reset_ms: int`。
  - `ModelQuota.interval_status -> Status`（property，等于 `status_of(interval_remaining_pct)`）。
  - `ModelQuota.weekly_status -> Status`（property，等于 `status_of(weekly_remaining_pct)`）。

- [ ] **Step 1: 写失败测试**

`tests/test_model.py`：

```python
from quota_monitor.model import (
    Status, status_of, format_duration, ModelQuota,
    GREEN_THRESHOLD, RED_THRESHOLD,
)


def test_thresholds_values():
    assert GREEN_THRESHOLD == 50
    assert RED_THRESHOLD == 20


def test_status_of_green_above_50():
    assert status_of(98) is Status.GREEN
    assert status_of(51) is Status.GREEN


def test_status_of_yellow_between_20_and_50_inclusive():
    assert status_of(50) is Status.YELLOW
    assert status_of(20) is Status.YELLOW
    assert status_of(35) is Status.YELLOW


def test_status_of_red_below_20():
    assert status_of(19) is Status.RED
    assert status_of(0) is Status.RED


def test_format_duration_hours_minutes():
    # 3h 5m = (3*3600 + 5*60) * 1000
    assert format_duration((3 * 3600 + 5 * 60) * 1000) == "3h 5m"


def test_format_duration_days_hours():
    # 5d 2h
    assert format_duration((5 * 86400 + 2 * 3600) * 1000) == "5d 2h"


def test_format_duration_minutes_only():
    assert format_duration(5 * 60 * 1000) == "5m"


def test_format_duration_zero():
    assert format_duration(0) == "0m"


def test_model_quota_status_properties():
    q = ModelQuota(
        name="general",
        interval_remaining_pct=98,
        weekly_remaining_pct=15,
        interval_used=0,
        interval_total=0,
        weekly_used=0,
        weekly_total=0,
        interval_reset_ms=0,
        weekly_reset_ms=0,
    )
    assert q.interval_status is Status.GREEN
    assert q.weekly_status is Status.RED
```

- [ ] **Step 2: 运行测试确认失败**

Run: `python -m pytest tests/test_model.py -q`
Expected: FAIL（`ModuleNotFoundError: No module named 'quota_monitor.model'`）

- [ ] **Step 3: 写最小实现**

`quota_monitor/model.py`：

```python
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

GREEN_THRESHOLD = 50
RED_THRESHOLD = 20


class Status(Enum):
    GREEN = "green"
    YELLOW = "yellow"
    RED = "red"


def status_of(pct: int) -> Status:
    if pct > GREEN_THRESHOLD:
        return Status.GREEN
    if pct >= RED_THRESHOLD:
        return Status.YELLOW
    return Status.RED


def format_duration(ms: int) -> str:
    total_seconds = ms // 1000
    days, rem = divmod(total_seconds, 86400)
    hours, rem = divmod(rem, 3600)
    minutes = rem // 60
    if days > 0:
        return f"{days}d {hours}h"
    if hours > 0:
        return f"{hours}h {minutes}m"
    return f"{minutes}m"


@dataclass
class ModelQuota:
    name: str
    interval_remaining_pct: int
    weekly_remaining_pct: int
    interval_used: int
    interval_total: int
    weekly_used: int
    weekly_total: int
    interval_reset_ms: int
    weekly_reset_ms: int

    @property
    def interval_status(self) -> Status:
        return status_of(self.interval_remaining_pct)

    @property
    def weekly_status(self) -> Status:
        return status_of(self.weekly_remaining_pct)
```

- [ ] **Step 4: 运行测试确认通过**

Run: `python -m pytest tests/test_model.py -q`
Expected: PASS（9 passed）

- [ ] **Step 5: Commit**

```bash
git add quota_monitor/model.py tests/test_model.py
git commit -m "feat: add ModelQuota data model and threshold logic"
```

---

### Task 3: 取数与解析（fetcher.py）

**Files:**
- Create: `quota_monitor/fetcher.py`
- Test: `tests/test_fetcher.py`

**Interfaces:**
- Consumes: `quota_monitor.model.ModelQuota`
- Produces:
  - `class FetchError(Exception)`：取数/解析失败时抛出。
  - `parse_quota(raw: dict) -> list[ModelQuota]`：把 mmx JSON dict 解析成列表；`base_resp.status_code != 0` 或缺 `model_remains` 时抛 `FetchError`。
  - `fetch(runner=None) -> list[ModelQuota]`：调用命令并解析。`runner` 是可注入的可调用对象 `() -> str`（返回 stdout 字符串），默认用 `_default_runner`（`subprocess.run(["mmx", "quota", "show", "--output", "json"], ...)`）。命令失败/超时/非零退出/非法 JSON 一律抛 `FetchError`。

- [ ] **Step 1: 写失败测试**

`tests/test_fetcher.py`：

```python
import json

import pytest

from quota_monitor.fetcher import parse_quota, fetch, FetchError
from quota_monitor.model import ModelQuota, Status

SAMPLE = {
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
            "current_weekly_remaining_percent": 100,
        },
        {
            "start_time": 1784649600000,
            "end_time": 1784736000000,
            "remains_time": 43534352,
            "current_interval_total_count": 3,
            "current_interval_usage_count": 3,
            "model_name": "video",
            "current_weekly_total_count": 21,
            "current_weekly_usage_count": 21,
            "weekly_start_time": 1784476800000,
            "weekly_end_time": 1785081600000,
            "weekly_remains_time": 389134352,
            "current_interval_status": 1,
            "current_interval_remaining_percent": 100,
            "current_weekly_status": 1,
            "current_weekly_remaining_percent": 100,
        },
    ],
    "base_resp": {"status_code": 0, "status_msg": "success"},
}


def test_parse_quota_returns_all_models():
    quotas = parse_quota(SAMPLE)
    assert [q.name for q in quotas] == ["general", "video"]


def test_parse_quota_maps_fields():
    general = parse_quota(SAMPLE)[0]
    assert isinstance(general, ModelQuota)
    assert general.interval_remaining_pct == 98
    assert general.weekly_remaining_pct == 100
    assert general.interval_used == 0
    assert general.interval_total == 0
    assert general.interval_reset_ms == 11134352
    assert general.weekly_reset_ms == 389134352
    assert general.interval_status is Status.GREEN


def test_parse_quota_video_counts():
    video = parse_quota(SAMPLE)[1]
    assert video.interval_used == 3
    assert video.interval_total == 3
    assert video.weekly_used == 21
    assert video.weekly_total == 21


def test_parse_quota_raises_on_bad_status_code():
    bad = {"model_remains": [], "base_resp": {"status_code": 1, "status_msg": "err"}}
    with pytest.raises(FetchError):
        parse_quota(bad)


def test_parse_quota_raises_on_missing_model_remains():
    with pytest.raises(FetchError):
        parse_quota({"base_resp": {"status_code": 0, "status_msg": "success"}})


def test_fetch_uses_injected_runner():
    quotas = fetch(runner=lambda: json.dumps(SAMPLE))
    assert [q.name for q in quotas] == ["general", "video"]


def test_fetch_raises_on_invalid_json():
    with pytest.raises(FetchError):
        fetch(runner=lambda: "not json")


def test_fetch_raises_when_runner_errors():
    def boom():
        raise RuntimeError("mmx failed")

    with pytest.raises(FetchError):
        fetch(runner=boom)
```

- [ ] **Step 2: 运行测试确认失败**

Run: `python -m pytest tests/test_fetcher.py -q`
Expected: FAIL（`ModuleNotFoundError: No module named 'quota_monitor.fetcher'`）

- [ ] **Step 3: 写最小实现**

`quota_monitor/fetcher.py`：

```python
from __future__ import annotations

import json
import subprocess
from typing import Callable

from quota_monitor.model import ModelQuota

MMX_COMMAND = ["mmx", "quota", "show", "--output", "json"]
COMMAND_TIMEOUT = 60


class FetchError(Exception):
    pass


def parse_quota(raw: dict) -> list[ModelQuota]:
    base = raw.get("base_resp", {})
    if base.get("status_code") != 0:
        raise FetchError(f"mmx returned status_code={base.get('status_code')}: {base.get('status_msg')}")
    if "model_remains" not in raw:
        raise FetchError("response missing 'model_remains'")

    quotas: list[ModelQuota] = []
    for item in raw["model_remains"]:
        quotas.append(
            ModelQuota(
                name=item["model_name"],
                interval_remaining_pct=item["current_interval_remaining_percent"],
                weekly_remaining_pct=item["current_weekly_remaining_percent"],
                interval_used=item["current_interval_usage_count"],
                interval_total=item["current_interval_total_count"],
                weekly_used=item["current_weekly_usage_count"],
                weekly_total=item["current_weekly_total_count"],
                interval_reset_ms=item["remains_time"],
                weekly_reset_ms=item["weekly_remains_time"],
            )
        )
    return quotas


def _default_runner() -> str:
    result = subprocess.run(
        MMX_COMMAND,
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT,
        check=True,
    )
    return result.stdout


def fetch(runner: Callable[[], str] | None = None) -> list[ModelQuota]:
    runner = runner or _default_runner
    try:
        stdout = runner()
    except Exception as exc:  # subprocess errors, timeout, injected errors
        raise FetchError(f"mmx command failed: {exc}") from exc

    try:
        raw = json.loads(stdout)
    except (ValueError, TypeError) as exc:
        raise FetchError(f"invalid JSON from mmx: {exc}") from exc

    return parse_quota(raw)
```

- [ ] **Step 4: 运行测试确认通过**

Run: `python -m pytest tests/test_fetcher.py -q`
Expected: PASS（8 passed）

- [ ] **Step 5: Commit**

```bash
git add quota_monitor/fetcher.py tests/test_fetcher.py
git commit -m "feat: add mmx fetcher and quota parsing"
```

---

### Task 4: 终端渲染（renderer.py）

**Files:**
- Create: `quota_monitor/renderer.py`
- Test: `tests/test_renderer.py`

**Interfaces:**
- Consumes: `quota_monitor.model.ModelQuota`、`quota_monitor.model.Status`
- Produces:
  - `STATUS_COLOR: dict[Status, str]`：`{GREEN: "green", YELLOW: "yellow", RED: "red"}`。
  - `format_usage(used: int, total: int) -> str`：`total == 0` 时返回 `"0/0"`，否则 `"{used}/{total}"`。
  - `build_table(quotas: list[ModelQuota], updated_at: str, refresh_seconds: int, stale_since: str | None = None) -> rich.table.Table`：构造完整表格；`stale_since` 非空时标题加 `⚠ 数据过期` 提示。列：模型 / 区间剩余 / 周剩余 / 区间用量 / 周用量 / 区间重置 / 周重置。

- [ ] **Step 1: 写失败测试**

`tests/test_renderer.py`（渲染层不强测视觉，只测纯函数与表格结构）：

```python
from rich.console import Console
from rich.table import Table

from quota_monitor.model import ModelQuota, Status
from quota_monitor.renderer import STATUS_COLOR, format_usage, build_table


def _sample_quotas():
    return [
        ModelQuota("general", 98, 100, 0, 0, 0, 0, 11134352, 389134352),
        ModelQuota("video", 15, 100, 3, 3, 21, 21, 43534352, 389134352),
    ]


def test_status_color_mapping():
    assert STATUS_COLOR[Status.GREEN] == "green"
    assert STATUS_COLOR[Status.YELLOW] == "yellow"
    assert STATUS_COLOR[Status.RED] == "red"


def test_format_usage_zero_total():
    assert format_usage(0, 0) == "0/0"


def test_format_usage_normal():
    assert format_usage(3, 21) == "3/21"


def test_build_table_returns_table_with_all_rows():
    table = build_table(_sample_quotas(), updated_at="10:32:15", refresh_seconds=60)
    assert isinstance(table, Table)
    assert table.row_count == 2


def test_build_table_renders_model_names():
    table = build_table(_sample_quotas(), updated_at="10:32:15", refresh_seconds=60)
    console = Console(width=200)
    with console.capture() as cap:
        console.print(table)
    out = cap.get()
    assert "general" in out
    assert "video" in out
    assert "98%" in out


def test_build_table_shows_stale_warning():
    table = build_table(
        _sample_quotas(), updated_at="10:32:15", refresh_seconds=60, stale_since="10:30:00"
    )
    console = Console(width=200)
    with console.capture() as cap:
        console.print(table)
    assert "数据过期" in cap.get()
```

- [ ] **Step 2: 运行测试确认失败**

Run: `python -m pytest tests/test_renderer.py -q`
Expected: FAIL（`ModuleNotFoundError: No module named 'quota_monitor.renderer'`）

- [ ] **Step 3: 写最小实现**

`quota_monitor/renderer.py`：

```python
from __future__ import annotations

from rich.table import Table

from quota_monitor.model import ModelQuota, Status, format_duration

STATUS_COLOR: dict[Status, str] = {
    Status.GREEN: "green",
    Status.YELLOW: "yellow",
    Status.RED: "red",
}

BAR_WIDTH = 12


def format_usage(used: int, total: int) -> str:
    if total == 0:
        return "0/0"
    return f"{used}/{total}"


def _bar(pct: int, status: Status) -> str:
    filled = round(pct / 100 * BAR_WIDTH)
    color = STATUS_COLOR[status]
    bar = "█" * filled + "░" * (BAR_WIDTH - filled)
    return f"[{color}]{bar}[/{color}] {pct}%"


def _pct_with_dot(pct: int, status: Status) -> str:
    color = STATUS_COLOR[status]
    return f"[{color}]{pct}%[/{color}]"


def build_table(
    quotas: list[ModelQuota],
    updated_at: str,
    refresh_seconds: int,
    stale_since: str | None = None,
) -> Table:
    title = f"MiniMax Token Plan 配额监控   刷新于 {updated_at}  (每 {refresh_seconds}s)"
    if stale_since:
        title = f"⚠ 数据过期 (上次成功 {stale_since})   " + title

    table = Table(title=title, expand=False)
    table.add_column("模型")
    table.add_column("区间剩余")
    table.add_column("周剩余")
    table.add_column("区间用量")
    table.add_column("周用量")
    table.add_column("区间重置")
    table.add_column("周重置")

    for q in quotas:
        table.add_row(
            q.name,
            _bar(q.interval_remaining_pct, q.interval_status),
            _pct_with_dot(q.weekly_remaining_pct, q.weekly_status),
            format_usage(q.interval_used, q.interval_total),
            format_usage(q.weekly_used, q.weekly_total),
            format_duration(q.interval_reset_ms),
            format_duration(q.weekly_reset_ms),
        )
    return table
```

- [ ] **Step 4: 运行测试确认通过**

Run: `python -m pytest tests/test_renderer.py -q`
Expected: PASS（6 passed）

- [ ] **Step 5: Commit**

```bash
git add quota_monitor/renderer.py tests/test_renderer.py
git commit -m "feat: add rich terminal renderer"
```

---

### Task 5: 入口循环与容错（__main__.py）

**Files:**
- Create: `quota_monitor/__main__.py`
- Test: `tests/test_main.py`

**Interfaces:**
- Consumes: `quota_monitor.fetcher.fetch`、`quota_monitor.fetcher.FetchError`、`quota_monitor.renderer.build_table`、`quota_monitor.model.ModelQuota`
- Produces:
  - `DEFAULT_REFRESH_SECONDS = 60`（模块级常量）。
  - `class MonitorState`：持有 `last_good: list[ModelQuota] | None`、`last_good_time: str | None`。
  - `refresh(state: MonitorState, now: str, fetch_fn=fetch) -> Table`：调用 `fetch_fn`；成功则更新 `last_good`/`last_good_time` 并返回正常表格；`FetchError` 且有 `last_good` 则返回带 `stale_since` 的表格；`FetchError` 且无 `last_good` 则返回一个错误提示表格（含错误信息）。
  - `main() -> None`：`rich.live.Live` 循环，间隔 `DEFAULT_REFRESH_SECONDS`，`KeyboardInterrupt` 干净退出。

- [ ] **Step 1: 写失败测试**

`tests/test_main.py`（测 `refresh` 的状态机，不测无限循环）：

```python
from rich.console import Console
from rich.table import Table

from quota_monitor.model import ModelQuota
from quota_monitor.fetcher import FetchError
from quota_monitor.__main__ import MonitorState, refresh, DEFAULT_REFRESH_SECONDS


def _quotas():
    return [ModelQuota("general", 98, 100, 0, 0, 0, 0, 11134352, 389134352)]


def _render(table: Table) -> str:
    console = Console(width=200)
    with console.capture() as cap:
        console.print(table)
    return cap.get()


def test_default_refresh_seconds():
    assert DEFAULT_REFRESH_SECONDS == 60


def test_refresh_success_updates_state():
    state = MonitorState()
    table = refresh(state, now="10:00:00", fetch_fn=lambda: _quotas())
    assert state.last_good is not None
    assert state.last_good_time == "10:00:00"
    assert "general" in _render(table)


def test_refresh_failure_with_last_good_shows_stale():
    state = MonitorState()
    refresh(state, now="10:00:00", fetch_fn=lambda: _quotas())

    def boom():
        raise FetchError("mmx down")

    table = refresh(state, now="10:01:00", fetch_fn=boom)
    out = _render(table)
    assert "数据过期" in out
    assert "general" in out  # still showing last good data


def test_refresh_failure_without_last_good_shows_error():
    state = MonitorState()

    def boom():
        raise FetchError("mmx down")

    table = refresh(state, now="10:00:00", fetch_fn=boom)
    out = _render(table)
    assert "mmx down" in out
```

- [ ] **Step 2: 运行测试确认失败**

Run: `python -m pytest tests/test_main.py -q`
Expected: FAIL（`ModuleNotFoundError`）

- [ ] **Step 3: 写最小实现**

`quota_monitor/__main__.py`：

```python
from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Callable

from rich.live import Live
from rich.table import Table

from quota_monitor.fetcher import fetch, FetchError
from quota_monitor.model import ModelQuota
from quota_monitor.renderer import build_table

DEFAULT_REFRESH_SECONDS = 60


@dataclass
class MonitorState:
    last_good: list[ModelQuota] | None = None
    last_good_time: str | None = None


def _error_table(message: str, now: str) -> Table:
    table = Table(title=f"⚠ 无法获取配额 ({now})")
    table.add_column("错误")
    table.add_row(message)
    return table


def refresh(
    state: MonitorState,
    now: str,
    fetch_fn: Callable[[], list[ModelQuota]] = fetch,
) -> Table:
    try:
        quotas = fetch_fn()
    except FetchError as exc:
        if state.last_good is not None:
            return build_table(
                state.last_good,
                updated_at=state.last_good_time or now,
                refresh_seconds=DEFAULT_REFRESH_SECONDS,
                stale_since=state.last_good_time,
            )
        return _error_table(str(exc), now)

    state.last_good = quotas
    state.last_good_time = now
    return build_table(
        quotas,
        updated_at=now,
        refresh_seconds=DEFAULT_REFRESH_SECONDS,
    )


def main() -> None:
    state = MonitorState()
    try:
        with Live(refresh_per_second=4, screen=False) as live:
            while True:
                now = datetime.now().strftime("%H:%M:%S")
                live.update(refresh(state, now))
                time.sleep(DEFAULT_REFRESH_SECONDS)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
```

- [ ] **Step 4: 运行测试确认通过**

Run: `python -m pytest tests/test_main.py -q`
Expected: PASS（4 passed）

- [ ] **Step 5: 全量测试**

Run: `python -m pytest -q`
Expected: PASS（全部通过，27 passed）

- [ ] **Step 6: Commit**

```bash
git add quota_monitor/__main__.py tests/test_main.py
git commit -m "feat: add main loop with fault tolerance"
```

---

### Task 6: 手动端到端验证与 README

**Files:**
- Create: `quota_monitor/README.md`

**Interfaces:**
- Consumes: 完整的 `quota_monitor` 包
- Produces: 无（文档 + 手动验证）

- [ ] **Step 1: 真实运行一次（真实 mmx 数据）**

Run: `python -m quota_monitor`
Expected: 终端出现配额表格，显示各模型的区间剩余进度条（绿/黄/红）、周剩余、用量、重置倒计时，标题栏含刷新时间；`Ctrl-C` 干净退出（无 traceback）。

> 若显示「数据过期」或错误面板，先手动跑 `mmx quota show --output json` 确认 mmx 本身正常。

- [ ] **Step 2: 写 README**

`quota_monitor/README.md`：

```markdown
# quota_monitor

实时监控 minimax（MiniMax）token plan 各模型的剩余流量。

## 依赖

- Python 3.10+
- `rich`（`pip install -r requirements.txt`）
- 本地已安装并登录 `mmx-cli`（数据源）

## 运行

    python -m quota_monitor

常驻刷新（默认每 60s），`Ctrl-C` 退出。

## 阈值

区间剩余百分比决定颜色：>50 绿、20–50 黄、<20 红。

## 架构

- `fetcher.py` — 调用 `mmx quota show --output json` 并解析成 `ModelQuota`
- `model.py` — 数据模型与阈值/状态逻辑
- `renderer.py` — `rich` 终端表格
- `__main__.py` — 取数→渲染→睡眠 循环 + 容错

将来接墨水屏/红绿灯：新增一个渲染器消费 `list[ModelQuota]`，`fetcher`/`model` 不动。

## 测试

    python -m pytest -q
```

- [ ] **Step 3: Commit**

```bash
git add quota_monitor/README.md
git commit -m "docs: add quota_monitor README"
```

---

## Self-Review

**1. Spec coverage：**
- 数据源 `mmx quota show --output json` → Task 3 fetcher ✓
- 各字段（区间剩余%/周剩余%/用量/重置倒计时）→ Task 2 model + Task 4 renderer ✓
- 总体状态只看区间剩余 → `interval_status` 用于进度条着色，Task 2/4 ✓
- 绿/黄/红三档阈值 → Task 2 `status_of` + 常量 ✓
- 常驻自动刷新 60s → Task 5 `main` 循环 ✓
- 容错（失败显示 last-good + 过期提示；首次失败显示错误面板；Ctrl-C 干净退出）→ Task 5 `refresh` + `main` ✓
- 除零边界（total=0 显示 0/0）→ Task 4 `format_usage` ✓
- 可插拔渲染器接缝（fetcher/model 不 import 渲染）→ Task 2/3 无 rich 导入 ✓
- 单元测试用真实样例 JSON → Task 3 `SAMPLE` ✓
- 运行方式 `python -m quota_monitor` → Task 5 `__main__` + Task 6 验证 ✓
- 非目标（硬件/IPC/告警/历史/--once）→ 计划未包含 ✓

**2. Placeholder scan：** 无 TBD/TODO；每个代码步骤含完整代码；每个测试步骤含完整断言。✓

**3. Type consistency：** `ModelQuota` 字段顺序在 model 定义、fetcher 构造、renderer/main 测试的位置参数中一致（name, interval_remaining_pct, weekly_remaining_pct, interval_used, interval_total, weekly_used, weekly_total, interval_reset_ms, weekly_reset_ms）；`status_of`、`format_duration`、`format_usage`、`build_table`、`refresh`、`MonitorState`、`FetchError`、`DEFAULT_REFRESH_SECONDS` 在定义与消费处签名一致。✓
