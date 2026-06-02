from dataclasses import dataclass
from datetime import datetime


@dataclass(slots=True)
class Reservation:
    id: str
    room_id: int
    reserver_name: str
    team_name: str
    purpose: str
    start_at: datetime
    end_at: datetime
    pin_hash: str
    created_at: datetime
    cancelled_at: datetime | None = None
    created_ip: str | None = None
    cancelled_ip: str | None = None

    @property
    def is_cancelled(self) -> bool:
        return self.cancelled_at is not None
