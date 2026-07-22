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
            "current_weekly_remaining_percent": 100,
            "current_weekly_status": 1,
            "current_interval_remaining_percent": 100,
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
    assert general.interval_used_status is Status.GREEN  # 剩余98 -> 已用2% -> 绿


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


def test_default_runner_resolves_via_which(monkeypatch):
    import quota_monitor.fetcher as fetcher_mod

    calls = {}

    def fake_which(name):
        calls["which"] = name
        return "/resolved/path/mmx.CMD"

    class FakeResult:
        stdout = "{}"

    def fake_run(cmd, **kwargs):
        calls["cmd0"] = cmd[0]
        calls["cmd_tail"] = cmd[1:]
        return FakeResult()

    monkeypatch.setattr(fetcher_mod.shutil, "which", fake_which)
    monkeypatch.setattr(fetcher_mod.subprocess, "run", fake_run)

    out = fetcher_mod._default_runner()
    assert calls["which"] == "mmx"
    assert calls["cmd0"] == "/resolved/path/mmx.CMD"
    assert calls["cmd_tail"] == ["quota", "show", "--output", "json"]
    assert out == "{}"