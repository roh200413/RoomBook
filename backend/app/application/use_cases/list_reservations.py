from datetime import datetime, timedelta

from app.domain.entities.reservation import Reservation
from app.domain.repositories.reservation_repository import ReservationRepository


class ListReservationsUseCase:
    def __init__(self, reservation_repository: ReservationRepository):
        self.reservation_repository = reservation_repository

    def execute(self, room_id: int, date: datetime) -> list[Reservation]:
        day_start = datetime(date.year, date.month, date.day)
        day_end = day_start + timedelta(days=1)
        return self.reservation_repository.list_for_day(room_id, day_start, day_end)
