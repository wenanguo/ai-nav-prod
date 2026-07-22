from rich.console import Console
from rich.table import Table

from quota_monitor.model import ModelQuota, Status
from quota_monitor.renderer import (
    STATUS_COLOR, MODEL_NAME_ZH, format_usage, model_name_zh, build_table,
)


def _sample_quotas():
    return [
        ModelQuota("general", 98, 100, 0, 0, 0, 0, 11134352, 389134352),
        ModelQuota("video", 15, 100, 3, 3, 21, 21, 43534352, 389134352),
    ]


def test_status_color_mapping():
    assert STATUS_COLOR[Status.GREEN] == "green"
    assert STATUS_COLOR[Status.YELLOW] == "yellow"
    assert STATUS_COLOR[Status.RED] == "red"


def test_model_name_zh_known():
    assert MODEL_NAME_ZH["general"] == "通用"
    assert MODEL_NAME_ZH["video"] == "视频"
    assert model_name_zh("general") == "通用"
    assert model_name_zh("video") == "视频"


def test_model_name_zh_unknown_falls_back_to_raw():
    assert model_name_zh("music") == "music"


def test_format_usage_zero_total():
    assert format_usage(0, 0) == "0/0"


def test_format_usage_normal():
    assert format_usage(3, 21) == "3/21"


def test_build_table_returns_table_with_all_rows():
    table = build_table(_sample_quotas(), updated_at="10:32:15", refresh_seconds=60)
    assert isinstance(table, Table)
    assert table.row_count == 2


def test_build_table_renders_chinese_names_and_used_pct():
    table = build_table(_sample_quotas(), updated_at="10:32:15", refresh_seconds=60)
    console = Console(width=200)
    with console.capture() as cap:
        console.print(table)
    out = cap.get()
    # 中文模型名
    assert "通用" in out
    assert "视频" in out
    assert "general" not in out
    # 展示已用而非剩余:general 剩余98 -> 已用2%
    assert "已用 2%" in out


def test_build_table_hides_weekly_columns():
    table = build_table(_sample_quotas(), updated_at="10:32:15", refresh_seconds=60)
    # 只保留区间相关列:模型 / 区间已用 / 区间用量 / 区间重置
    assert table.columns[0].header == "模型"
    assert [c.header for c in table.columns] == ["模型", "区间已用", "区间用量", "区间重置"]
    console = Console(width=200)
    with console.capture() as cap:
        console.print(table)
    out = cap.get()
    assert "周已用" not in out
    assert "周用量" not in out
    assert "周重置" not in out


def test_build_table_shows_row_separators():
    table = build_table(_sample_quotas(), updated_at="10:32:15", refresh_seconds=60)
    # 行间分隔线,把每个模型分开
    assert table.show_lines is True


def test_build_table_shows_stale_warning():
    table = build_table(
        _sample_quotas(), updated_at="10:32:15", refresh_seconds=60, stale_since="10:30:00"
    )
    console = Console(width=200)
    with console.capture() as cap:
        console.print(table)
    assert "数据过期" in cap.get()