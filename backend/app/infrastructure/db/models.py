from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.infrastructure.db.base import Base


class RoomModel(Base):
    __tablename__ = "rooms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    location: Mapped[str] = mapped_column(String(100), nullable=False)
    floor: Mapped[str] = mapped_column(String(50), default="1F", nullable=False)
    capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    map_x: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    map_y: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    floorplan_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    floorplan_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    tablet_width: Mapped[int] = mapped_column(Integer, default=1280, nullable=False)
    tablet_height: Mapped[int] = mapped_column(Integer, default=800, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    reservations: Mapped[list["ReservationModel"]] = relationship(back_populates="room")


class ReservationModel(Base):
    __tablename__ = "reservations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id"), nullable=False)
    reserver_name: Mapped[str] = mapped_column(String(80), nullable=False)
    team_name: Mapped[str] = mapped_column(String(80), nullable=False)
    purpose: Mapped[str] = mapped_column(String(255), nullable=False)
    start_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    pin_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    cancelled_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)

    room: Mapped[RoomModel] = relationship(back_populates="reservations")


class ReservationAuditLogModel(Base):
    __tablename__ = "reservation_audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    reservation_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    room_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    action: Mapped[str] = mapped_column(String(30), nullable=False)
    reserver_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    team_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    purpose: Mapped[str | None] = mapped_column(String(255), nullable=True)
    start_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    end_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    client_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)
    detail: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
