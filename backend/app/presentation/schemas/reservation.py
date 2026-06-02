from datetime import datetime

from pydantic import BaseModel, Field


class CreateReservationRequest(BaseModel):
    room_id: int
    reserver_name: str = Field(min_length=1, max_length=80)
    team_name: str = Field(min_length=1, max_length=80)
    purpose: str = Field(min_length=1, max_length=255)
    start_at: datetime
    end_at: datetime
    pin: str = Field(min_length=4, max_length=10)


class ReservationResponse(BaseModel):
    id: str
    room_id: int
    reserver_name: str
    team_name: str
    purpose: str
    start_at: datetime
    end_at: datetime
    created_at: datetime
    cancelled_at: datetime | None


class CancelReservationRequest(BaseModel):
    pin: str = Field(min_length=4, max_length=10)
