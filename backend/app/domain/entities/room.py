from dataclasses import dataclass


@dataclass(slots=True)
class Room:
    id: int
    name: str
    location: str
    floor: str
    capacity: int
    map_x: int = 50
    map_y: int = 50
    floorplan_id: str | None = None
    floorplan_name: str | None = None
    tablet_width: int = 1280
    tablet_height: int = 800
    is_active: bool = True
