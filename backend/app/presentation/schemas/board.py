from pydantic import BaseModel

from app.presentation.schemas.reservation import ReservationResponse


class RoomBoardResponse(BaseModel):
    room_id: int
    room_name: str
    location: str
    floor: str
    status: str
    now_reservation: ReservationResponse | None
    next_reservation: ReservationResponse | None
    today_reservations: list[ReservationResponse]
