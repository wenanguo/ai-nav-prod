from __future__ import annotations

from rich.table import Table

from quota_monitor.model import ModelQuota, Status, format_duration

STATUS_COLOR: dict[Status, str] = {
    Status.GREEN: "green",
    Status.YELLOW: "yellow",
    Status.RED: "red",
}

BAR_WIDTH = 12


def format_usage(used: int, total: int) -> str:
    if total == 0:
        return "0/0"
    return f"{used}/{total}"


def _bar(pct: int, status: Status) -> str:
    filled = round(pct / 100 * BAR_WIDTH)
    color = STATUS_COLOR[status]
    bar = "█" * filled + "░" * (BAR_WIDTH - filled)
    return f"[{color}]{bar}[/{color}] {pct}%"


def _pct_with_dot(pct: int, status: Status) -> str:
    color = STATUS_COLOR[status]
    return f"[{color}]{pct}%[/{color}]"


def build_table(
    quotas: list[ModelQuota],
    updated_at: str,
    refresh_seconds: int,
    stale_since: str | None = None,
) -> Table:
    title = f"MiniMax Token Plan 配额监控   刷新于 {updated_at}  (每 {refresh_seconds}s)"
    if stale_since:
        title = f"⚠ 数据过期 (上次成功 {stale_since})   " + title

    table = Table(title=title, expand=False)
    table.add_column("模型")
    table.add_column("区间剩余")
    table.add_column("周剩余")
    table.add_column("区间用量")
    table.add_column("周用量")
    table.add_column("区间重置")
    table.add_column("周重置")

    for q in quotas:
        table.add_row(
            q.name,
            _bar(q.interval_remaining_pct, q.interval_status),
            _pct_with_dot(q.weekly_remaining_pct, q.weekly_status),
            format_usage(q.interval_used, q.interval_total),
            format_usage(q.weekly_used, q.weekly_total),
            format_duration(q.interval_reset_ms),
            format_duration(q.weekly_reset_ms),
        )
    return table