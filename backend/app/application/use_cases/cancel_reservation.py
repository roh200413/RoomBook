from dataclasses import dataclass
from datetime import datetime

from app.domain.entities.reservation import Reservation
from app.domain.repositories.reservation_repository import ReservationRepository
from app.infrastructure.security.pin import verify_pin


@dataclass(slots=True)
class CancelReservationCommand:
    reservation_id: str
    pin: str
    client_ip: str | None = None


class CancelReservationUseCase:
    def __init__(self, reservation_repository: ReservationRepository):
        self.reservation_repository = reservation_repository

    def execute(self, command: CancelReservationCommand) -> Reservation:
        reservation = self.reservation_repository.get_by_id(command.reservation_id)
        if reservation is None:
            raise ValueError("reservation not found")
        if reservation.is_cancelled:
            raise ValueError("reservation already cancelled")

        if not verify_pin(command.pin, reservation.pin_hash):
            raise ValueError("invalid pin")

        cancelled = self.reservation_repository.cancel(
            reservation_id=command.reservation_id,
            cancelled_at=datetime.now(),
            cancelled_ip=command.client_ip,
        )
        if cancelled is None:
            raise ValueError("failed to cancel reservation")
        return cancelled
