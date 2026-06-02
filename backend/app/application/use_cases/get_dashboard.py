from dataclasses import dataclass
from datetime import datetime, timedelta

from app.domain.repositories.reservation_repository import ReservationRepository
from app.domain.repositories.room_repository import RoomRepository


@dataclass(slots=True)
class RoomOccupancy:
    room_id: int
    room_name: str
    is_active: bool
    has_now: bool
    total_today: int


@dataclass(slots=True)
class DashboardSummary:
    total_rooms: int
    active_rooms: int
    today_reservations: int
    in_use_rooms: int
    occupancy_by_room: list[RoomOccupancy]


class GetDashboardUseCase:
    def __init__(
        self,
        room_repository: RoomRepository,
        reservation_repository: ReservationRepository,
    ):
        self.room_repository = room_repository
        self.reservation_repository = reservation_repository

    def execute(self, date: datetime) -> DashboardSummary:
        rooms = self.room_repository.list_all()
        day_start = datetime(date.year, date.month, date.day)
        day_end = day_start + timedelta(days=1)
        now = datetime.now()

        occupancy_items: list[RoomOccupancy] = []
        today_reservations = 0
        in_use_rooms = 0

        for room in rooms:
            reservations = self.reservation_repository.list_for_day(room.id, day_start, day_end)
            active_reservations = [item for item in reservations if not item.is_cancelled]
            today_reservations += len(active_reservations)
            has_now = any(item.start_at <= now < item.end_at for item in active_reservations)
            if has_now:
                in_use_rooms += 1
            occupancy_items.append(
                RoomOccupancy(
                    room_id=room.id,
                    room_name=room.name,
                    is_active=room.is_active,
                    has_now=has_now,
                    total_today=len(active_reservations),
                )
            )

        return DashboardSummary(
            total_rooms=len(rooms),
            active_rooms=len([room for room in rooms if room.is_active]),
            today_reservations=today_reservations,
            in_use_rooms=in_use_rooms,
            occupancy_by_room=occupancy_items,
        )
