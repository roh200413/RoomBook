from dataclasses import dataclass
from datetime import datetime
from uuid import uuid4

from app.domain.entities.reservation import Reservation
from app.domain.repositories.reservation_repository import ReservationRepository
from app.domain.repositories.room_repository import RoomRepository
from app.domain.services.reservation_policy import ReservationPolicy
from app.infrastructure.security.pin import hash_pin


@dataclass(slots=True)
class CreateReservationCommand:
    room_id: int
    reserver_name: str
    team_name: str
    purpose: str
    start_at: datetime
    end_at: datetime
    pin: str
    client_ip: str | None = None


class CreateReservationUseCase:
    def __init__(
        self,
        room_repository: RoomRepository,
        reservation_repository: ReservationRepository,
    ):
        self.room_repository = room_repository
        self.reservation_repository = reservation_repository

    def execute(self, command: CreateReservationCommand) -> Reservation:
        room = self.room_repository.get_by_id(command.room_id)
        if room is None or not room.is_active:
            raise ValueError("room does not exist or is inactive")

        ReservationPolicy.validate_time_range(command.start_at, command.end_at)
        conflicts = self.reservation_repository.list_conflicts(
            room_id=command.room_id,
            start_at=command.start_at,
            end_at=command.end_at,
        )
        if ReservationPolicy.has_overlap(command.start_at, command.end_at, conflicts):
            raise ValueError("time slot conflict")

        now = datetime.now()
        reservation = Reservation(
            id=str(uuid4()),
            room_id=command.room_id,
            reserver_name=command.reserver_name.strip(),
            team_name=command.team_name.strip(),
            purpose=command.purpose.strip(),
            start_at=command.start_at,
            end_at=command.end_at,
            pin_hash=hash_pin(command.pin),
            created_at=now,
            created_ip=command.client_ip,
        )
        return self.reservation_repository.create(reservation)
