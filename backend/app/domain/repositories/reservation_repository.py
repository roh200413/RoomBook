from abc import ABC, abstractmethod
from datetime import datetime

from app.domain.entities.reservation import Reservation


class ReservationRepository(ABC):
    @abstractmethod
    def create(self, reservation: Reservation) -> Reservation:
        raise NotImplementedError

    @abstractmethod
    def get_by_id(self, reservation_id: str) -> Reservation | None:
        raise NotImplementedError

    @abstractmethod
    def list_for_day(self, room_id: int, day_start: datetime, day_end: datetime) -> list[Reservation]:
        raise NotImplementedError

    @abstractmethod
    def list_conflicts(self, room_id: int, start_at: datetime, end_at: datetime) -> list[Reservation]:
        raise NotImplementedError

    @abstractmethod
    def cancel(
        self,
        reservation_id: str,
        cancelled_at: datetime,
        cancelled_ip: str | None = None,
    ) -> Reservation | None:
        raise NotImplementedError

    @abstractmethod
    def list_by_range(self, start: datetime, end: datetime) -> list[Reservation]:
        """Returns all non-cancelled reservations across all rooms for the date range."""
        raise NotImplementedError
