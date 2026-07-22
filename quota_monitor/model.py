from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

# 已用量阈值(按使用量着色):已用 <50 绿、50-80 黄、>80 红
USED_YELLOW_THRESHOLD = 50
USED_RED_THRESHOLD = 80


class Status(Enum):
    GREEN = "green"
    YELLOW = "yellow"
    RED = "red"


def used_status_of(used_pct: int) -> Status:
    """按已用百分比着色:用得少=绿(安全),用得多=红(告警)。"""
    if used_pct <= USED_YELLOW_THRESHOLD - 1:
        return Status.GREEN
    if used_pct <= USED_RED_THRESHOLD:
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
    def interval_used_pct(self) -> int:
        return 100 - self.interval_remaining_pct

    @property
    def weekly_used_pct(self) -> int:
        return 100 - self.weekly_remaining_pct

    @property
    def interval_used_status(self) -> Status:
        return used_status_of(self.interval_used_pct)

    @property
    def weekly_used_status(self) -> Status:
        return used_status_of(self.weekly_used_pct)