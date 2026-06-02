from pydantic import BaseModel


class RoomResponse(BaseModel):
    id: int
    name: str
    location: str
    floor: str
    capacity: int
    map_x: int
    map_y: int
    floorplan_id: str | None = None
    floorplan_name: str | None = None
    tablet_width: int
    tablet_height: int
    is_active: bool
