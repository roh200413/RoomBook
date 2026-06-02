from datetime import datetime

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.domain.entities.reservation import Reservation
from app.domain.entities.room import Room
from app.domain.repositories.reservation_repository import ReservationRepository
from app.domain.repositories.room_repository import RoomRepository
from app.infrastructure.db.models import ReservationModel, RoomModel


def to_room_entity(model: RoomModel) -> Room:
    return Room(
        id=model.id,
        name=model.name,
        location=model.location,
        floor=model.floor,
        capacity=model.capacity,
        map_x=model.map_x,
        map_y=model.map_y,
        floorplan_id=model.floorplan_id,
        floorplan_name=model.floorplan_name,
        tablet_width=model.tablet_width,
        tablet_height=model.tablet_height,
        is_active=model.is_active,
    )


def to_reservation_entity(model: ReservationModel) -> Reservation:
    return Reservation(
        id=model.id,
        room_id=model.room_id,
        reserver_name=model.reserver_name,
        team_name=model.team_name,
        purpose=model.purpose,
        start_at=model.start_at,
        end_at=model.end_at,
        pin_hash=model.pin_hash,
        created_at=model.created_at,
        cancelled_at=model.cancelled_at,
        created_ip=model.created_ip,
        cancelled_ip=model.cancelled_ip,
    )


class SqlAlchemyRoomRepository(RoomRepository):
    def __init__(self, db: Session):
        self.db = db

    def list_active(self) -> list[Room]:
        stmt = select(RoomModel).where(RoomModel.is_active.is_(True)).order_by(RoomModel.name.asc())
        return [to_room_entity(row) for row in self.db.scalars(stmt).all()]

    def list_all(self) -> list[Room]:
        stmt = select(RoomModel).order_by(RoomModel.name.asc())
        return [to_room_entity(row) for row in self.db.scalars(stmt).all()]

    def get_by_id(self, room_id: int) -> Room | None:
        model = self.db.get(RoomModel, room_id)
        if model is None:
            return None
        return to_room_entity(model)

    def create(self, room: Room) -> Room:
        model = RoomModel(
            name=room.name,
            location=room.location,
            floor=room.floor,
            capacity=room.capacity,
            map_x=room.map_x,
            map_y=room.map_y,
            floorplan_id=room.floorplan_id,
            floorplan_name=room.floorplan_name,
            tablet_width=room.tablet_width,
            tablet_height=room.tablet_height,
            is_active=room.is_active,
        )
        self.db.add(model)
        self.db.commit()
        self.db.refresh(model)
        return to_room_entity(model)

    def update(self, room: Room) -> Room | None:
        model = self.db.get(RoomModel, room.id)
        if model is None:
            return None
        model.name = room.name
        model.location = room.location
        model.floor = room.floor
        model.capacity = room.capacity
        model.map_x = room.map_x
        model.map_y = room.map_y
        model.floorplan_id = room.floorplan_id
        model.floorplan_name = room.floorplan_name
        model.tablet_width = room.tablet_width
        model.tablet_height = room.tablet_height
        model.is_active = room.is_active
        self.db.commit()
        self.db.refresh(model)
        return to_room_entity(model)


class SqlAlchemyReservationRepository(ReservationRepository):
    def __init__(self, db: Session):
        self.db = db

    def create(self, reservation: Reservation) -> Reservation:
        model = ReservationModel(
            id=reservation.id,
            room_id=reservation.room_id,
            reserver_name=reservation.reserver_name,
            team_name=reservation.team_name,
            purpose=reservation.purpose,
            start_at=reservation.start_at,
            end_at=reservation.end_at,
            pin_hash=reservation.pin_hash,
            created_at=reservation.created_at,
            cancelled_at=reservation.cancelled_at,
            created_ip=reservation.created_ip,
            cancelled_ip=reservation.cancelled_ip,
        )
        self.db.add(model)
        self.db.commit()
        self.db.refresh(model)
        return to_reservation_entity(model)

    def get_by_id(self, reservation_id: str) -> Reservation | None:
        model = self.db.get(ReservationModel, reservation_id)
        if model is None:
            return None
        return to_reservation_entity(model)

    def list_for_day(self, room_id: int, day_start: datetime, day_end: datetime) -> list[Reservation]:
        stmt = (
            select(ReservationModel)
            .where(
                and_(
                    ReservationModel.room_id == room_id,
                    ReservationModel.start_at < day_end,
                    ReservationModel.end_at > day_start,
                )
            )
            .order_by(ReservationModel.start_at.asc())
        )
        return [to_reservation_entity(row) for row in self.db.scalars(stmt).all()]

    def list_conflicts(self, room_id: int, start_at: datetime, end_at: datetime) -> list[Reservation]:
        stmt = (
            select(ReservationModel)
            .where(
                and_(
                    ReservationModel.room_id == room_id,
                    ReservationModel.cancelled_at.is_(None),
                    ReservationModel.start_at < end_at,
                    ReservationModel.end_at > start_at,
                )
            )
            .order_by(ReservationModel.start_at.asc())
        )
        return [to_reservation_entity(row) for row in self.db.scalars(stmt).all()]

    def cancel(self, reservation_id: str, cancelled_at: datetime, cancelled_ip: str | None = None) -> Reservation | None:
        model = self.db.get(ReservationModel, reservation_id)
        if model is None:
            return None
        model.cancelled_at = cancelled_at
        model.cancelled_ip = cancelled_ip
        self.db.commit()
        self.db.refresh(model)
        return to_reservation_entity(model)

    def list_by_range(self, start: datetime, end: datetime) -> list[Reservation]:
        stmt = (
            select(ReservationModel)
            .where(
                and_(
                    ReservationModel.cancelled_at.is_(None),
                    ReservationModel.start_at < end,
                    ReservationModel.end_at > start,
                )
            )
            .order_by(ReservationModel.start_at.asc())
        )
        return [to_reservation_entity(row) for row in self.db.scalars(stmt).all()]
