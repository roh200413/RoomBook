from fastapi import APIRouter, Depends

from app.application.use_cases.list_rooms import ListRoomsUseCase
from app.container import get_list_rooms_use_case
from app.presentation.schemas.room import RoomResponse

router = APIRouter(prefix="/rooms", tags=["rooms"])


@router.get("", response_model=list[RoomResponse])
def list_rooms(use_case: ListRoomsUseCase = Depends(get_list_rooms_use_case)):
    rooms = use_case.execute()
    return [
        RoomResponse(
            id=room.id,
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
        for room in rooms
    ]
