from dataclasses import dataclass

from app.domain.entities.room import Room
from app.domain.repositories.room_repository import RoomRepository


@dataclass(slots=True)
class CreateRoomCommand:
    name: str
    location: str
    floor: str
    capacity: int
    map_x: int
    map_y: int
    floorplan_id: str | None
    floorplan_name: str | None
    tablet_width: int
    tablet_height: int


@dataclass(slots=True)
class UpdateRoomCommand:
    room_id: int
    name: str
    location: str
    floor: str
    capacity: int
    map_x: int
    map_y: int
    floorplan_id: str | None
    floorplan_name: str | None
    tablet_width: int
    tablet_height: int
    is_active: bool


class ManageRoomsUseCase:
    def __init__(self, room_repository: RoomRepository):
        self.room_repository = room_repository

    def list_all(self) -> list[Room]:
        return self.room_repository.list_all()

    def create(self, command: CreateRoomCommand) -> Room:
        room = Room(
            id=0,
            name=command.name.strip(),
            location=command.location.strip(),
            floor=command.floor.strip() or "space",
            capacity=command.capacity,
            map_x=max(0, min(100, command.map_x)),
            map_y=max(0, min(100, command.map_y)),
            floorplan_id=(command.floorplan_id or "").strip() or None,
            floorplan_name=(command.floorplan_name or "").strip() or None,
            tablet_width=max(600, min(3840, command.tablet_width)),
            tablet_height=max(400, min(2160, command.tablet_height)),
            is_active=True,
        )
        return self.room_repository.create(room)

    def update(self, command: UpdateRoomCommand) -> Room:
        existing = self.room_repository.get_by_id(command.room_id)
        if existing is None:
            raise ValueError("room not found")

        next_room = Room(
            id=command.room_id,
            name=command.name.strip(),
            location=command.location.strip(),
            floor=command.floor.strip() or existing.floor or "space",
            capacity=command.capacity,
            map_x=max(0, min(100, command.map_x)),
            map_y=max(0, min(100, command.map_y)),
            floorplan_id=(command.floorplan_id or existing.floorplan_id or "").strip() or None,
            floorplan_name=(command.floorplan_name or existing.floorplan_name or "").strip() or None,
            tablet_width=max(600, min(3840, command.tablet_width)),
            tablet_height=max(400, min(2160, command.tablet_height)),
            is_active=command.is_active,
        )
        updated = self.room_repository.update(next_room)
        if updated is None:
            raise ValueError("room update failed")
        return updated
