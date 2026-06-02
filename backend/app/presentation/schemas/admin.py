from datetime import datetime

from pydantic import BaseModel, Field

from app.presentation.schemas.room import RoomResponse


class CreateRoomRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    location: str = Field(min_length=1, max_length=100)
    floor: str = Field(default="space", min_length=1, max_length=50)
    capacity: int = Field(ge=1, le=200)
    map_x: int = Field(ge=0, le=100)
    map_y: int = Field(ge=0, le=100)
    floorplan_id: str | None = Field(default=None, max_length=100)
    floorplan_name: str | None = Field(default=None, max_length=120)
    tablet_width: int = Field(ge=600, le=3840, default=1280)
    tablet_height: int = Field(ge=400, le=2160, default=800)


class UpdateRoomRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    location: str = Field(min_length=1, max_length=100)
    floor: str = Field(default="space", min_length=1, max_length=50)
    capacity: int = Field(ge=1, le=200)
    map_x: int = Field(ge=0, le=100)
    map_y: int = Field(ge=0, le=100)
    floorplan_id: str | None = Field(default=None, max_length=100)
    floorplan_name: str | None = Field(default=None, max_length=120)
    tablet_width: int = Field(ge=600, le=3840)
    tablet_height: int = Field(ge=400, le=2160)
    is_active: bool


class RoomOccupancyResponse(BaseModel):
    room_id: int
    room_name: str
    is_active: bool
    has_now: bool
    total_today: int


class DashboardResponse(BaseModel):
    total_rooms: int
    active_rooms: int
    today_reservations: int
    in_use_rooms: int
    occupancy_by_room: list[RoomOccupancyResponse]


class AdminRoomsResponse(BaseModel):
    rooms: list[RoomResponse]


class ReservationAuditLogResponse(BaseModel):
    id: int
    reservation_id: str | None
    room_id: int | None
    action: str
    reserver_name: str | None
    team_name: str | None
    purpose: str | None
    start_at: datetime | None
    end_at: datetime | None
    client_ip: str | None
    user_agent: str | None
    detail: str | None
    created_at: datetime


class AdminReservationResponse(BaseModel):
    id: str
    room_id: int
    room_name: str | None
    reserver_name: str
    team_name: str
    purpose: str
    start_at: datetime
    end_at: datetime
    created_at: datetime
    cancelled_at: datetime | None
    created_ip: str | None
    cancelled_ip: str | None
