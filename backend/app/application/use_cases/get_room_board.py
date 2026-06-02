from dataclasses import dataclass
from datetime import datetime, timedelta

from app.domain.entities.reservation import Reservation
from app.domain.repositories.reservation_repository import ReservationRepository
from app.domain.repositories.room_repository import RoomRepository


@dataclass(slots=True)
class RoomBoard:
    room_id: int
    room_name: str
    location: str
    floor: str
    status: str
    now_reservation: Reservation | None
    next_reservation: Reservation | None
    today_reservations: list[Reservation]


class GetRoomBoardUseCase:
    def __init__(
        self,
        room_repository: RoomRepository,
        reservation_repository: ReservationRepository,
    ):
        self.room_repository = room_repository
        self.reservation_repository = reservation_repository

    def execute(self, room_id: int, date: datetime) -> RoomBoard:
        room = self.room_repository.get_by_id(room_id)
        if room is None:
            raise ValueError("room not found")

        day_start = datetime(date.year, date.month, date.day)
        day_end = day_start + timedelta(days=1)
        today = datetime.now()
        if date.hour or date.minute or date.second or date.microsecond:
            now = date
        elif day_start.date() == today.date():
            now = today
        else:
            now = day_start
        reservations = self.reservation_repository.list_for_day(room_id, day_start, day_end)
        active = [item for item in reservations if not item.is_cancelled]
        current = next((item for item in active if item.start_at <= now < item.end_at), None)
        upcoming = sorted([item for item in active if item.start_at > now], key=lambda item: item.start_at)
        next_item = upcoming[0] if upcoming else None

        return RoomBoard(
            room_id=room.id,
            room_name=room.name,
            location=room.location,
            floor=room.floor,
            status="in_use" if current else "available",
            now_reservation=current,
            next_reservation=next_item,
            today_reservations=active,
        )
