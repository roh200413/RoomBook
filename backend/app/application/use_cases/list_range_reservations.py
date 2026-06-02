from datetime import datetime

from app.domain.entities.reservation import Reservation
from app.domain.repositories.reservation_repository import ReservationRepository


class ListRangeReservationsUseCase:
    def __init__(self, reservation_repo: ReservationRepository):
        self.reservation_repo = reservation_repo

    def execute(self, start: datetime, end: datetime) -> list[Reservation]:
        return self.reservation_repo.list_by_range(start, end)
