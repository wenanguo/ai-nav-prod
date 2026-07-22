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