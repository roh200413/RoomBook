from app.domain.entities.room import Room
from app.domain.repositories.room_repository import RoomRepository


class ListRoomsUseCase:
    def __init__(self, room_repository: RoomRepository):
        self.room_repository = room_repository

    def execute(self) -> list[Room]:
        return self.room_repository.list_active()
