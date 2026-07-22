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