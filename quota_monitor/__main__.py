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
