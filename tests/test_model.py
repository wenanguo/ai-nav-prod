from quota_monitor.model import (
    Status, used_status_of, format_duration, ModelQuota,
    USED_YELLOW_THRESHOLD, USED_RED_THRESHOLD,
)


def test_thresholds_values():
    assert USED_YELLOW_THRESHOLD == 50
    assert USED_RED_THRESHOLD == 80


def test_used_status_green_below_50():
    # 已用越少越安全(绿)
    assert used_status_of(0) is Status.GREEN
    assert used_status_of(49) is Status.GREEN


def test_used_status_yellow_between_50_and_80_inclusive():
    assert used_status_of(50) is Status.YELLOW
    assert used_status_of(80) is Status.YELLOW
    assert used_status_of(65) is Status.YELLOW


def test_used_status_red_above_80():
    assert used_status_of(81) is Status.RED
    assert used_status_of(100) is Status.RED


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


def test_model_quota_used_pct_and_status():
    q = ModelQuota(
        name="general",
        interval_remaining_pct=98,   # 已用 2% -> 绿
        weekly_remaining_pct=15,     # 已用 85% -> 红
        interval_used=0,
        interval_total=0,
        weekly_used=0,
        weekly_total=0,
        interval_reset_ms=0,
        weekly_reset_ms=0,
    )
    assert q.interval_used_pct == 2
    assert q.weekly_used_pct == 85
    assert q.interval_used_status is Status.GREEN
    assert q.weekly_used_status is Status.RED