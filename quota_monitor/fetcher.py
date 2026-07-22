from __future__ import annotations

import json
import shutil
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
    executable = shutil.which(MMX_COMMAND[0]) or MMX_COMMAND[0]
    result = subprocess.run(
        [executable, *MMX_COMMAND[1:]],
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