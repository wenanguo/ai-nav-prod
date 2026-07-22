from __future__ import annotations

from rich.table import Table

from quota_monitor.model import ModelQuota, Status, format_duration

STATUS_COLOR: dict[Status, str] = {
    Status.GREEN: "green",
    Status.YELLOW: "yellow",
    Status.RED: "red",
}

# 模型名中文映射;未知模型回退原名。
MODEL_NAME_ZH: dict[str, str] = {
    "general": "通用",
    "video": "视频",
}

BAR_WIDTH = 10


def model_name_zh(name: str) -> str:
    return MODEL_NAME_ZH.get(name, name)


def format_usage(used: int, total: int) -> str:
    if total == 0:
        return "0/0"
    return f"{used}/{total}"


def _used_bar(used_pct: int, status: Status) -> str:
    """按已用百分比渲染进度条(填充=已用),颜色按已用量三档着色。"""
    clamped = max(0, min(100, used_pct))
    filled = round(clamped / 100 * BAR_WIDTH)
    color = STATUS_COLOR[status]
    bar = "█" * filled + "░" * (BAR_WIDTH - filled)
    return f"[{color}]{bar}[/{color}] 已用 {used_pct}%"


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
    table.add_column("模型", no_wrap=True)
    table.add_column("区间已用", no_wrap=True)
    table.add_column("周已用", no_wrap=True)
    table.add_column("区间用量", no_wrap=True)
    table.add_column("周用量", no_wrap=True)
    table.add_column("区间重置", no_wrap=True)
    table.add_column("周重置", no_wrap=True)

    for q in quotas:
        table.add_row(
            model_name_zh(q.name),
            _used_bar(q.interval_used_pct, q.interval_used_status),
            _used_bar(q.weekly_used_pct, q.weekly_used_status),
            format_usage(q.interval_used, q.interval_total),
            format_usage(q.weekly_used, q.weekly_total),
            format_duration(q.interval_reset_ms),
            format_duration(q.weekly_reset_ms),
        )
    return table
