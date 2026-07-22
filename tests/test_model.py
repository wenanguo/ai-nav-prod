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