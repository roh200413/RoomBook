from abc import ABC, abstractmethod

from app.domain.entities.room import Room


class RoomRepository(ABC):
    @abstractmethod
    def list_active(self) -> list[Room]:
        raise NotImplementedError

    @abstractmethod
    def list_all(self) -> list[Room]:
        raise NotImplementedError

    @abstractmethod
    def get_by_id(self, room_id: int) -> Room | None:
        raise NotImplementedError

    @abstractmethod
    def create(self, room: Room) -> Room:
        raise NotImplementedError

    @abstractmethod
    def update(self, room: Room) -> Room | None:
        raise NotImplementedError
