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
    assert "通用" in _render(table)  # general 渲染为中文


def test_refresh_failure_with_last_good_shows_stale():
    state = MonitorState()
    refresh(state, now="10:00:00", fetch_fn=lambda: _quotas())

    def boom():
        raise FetchError("mmx down")

    table = refresh(state, now="10:01:00", fetch_fn=boom)
    out = _render(table)
    assert "数据过期" in out
    assert "通用" in out  # still showing last good data (中文名)


def test_refresh_failure_without_last_good_shows_error():
    state = MonitorState()

    def boom():
        raise FetchError("mmx down")

    table = refresh(state, now="10:00:00", fetch_fn=boom)
    out = _render(table)
    assert "mmx down" in out
