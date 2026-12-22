from datetime import UTC, date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

SAO_PAULO: Final = ZoneInfo("America/Sao_Paulo")


def pix_due_date(now: datetime) -> date:
    """Amanhã no fuso de São Paulo."""
    return now.astimezone(SAO_PAULO).date() + timedelta(days=1)


def end_of_day_utc(day: date) -> datetime:
    return datetime.combine(day, time(23, 59, 59), tzinfo=SAO_PAULO).astimezone(UTC)
