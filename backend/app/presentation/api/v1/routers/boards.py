from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query

from app.application.use_cases.get_room_board import GetRoomBoardUseCase
from app.container import get_room_board_use_case
from app.presentation.schemas.board import RoomBoardResponse
from app.presentation.schemas.reservation import ReservationResponse

router = APIRouter(prefix="/boards", tags=["boards"])


@router.get("/rooms/{room_id}", response_model=RoomBoardResponse)
def get_room_board(
    room_id: int,
    date: str = Query(..., description="YYYY-MM-DD"),
    use_case: GetRoomBoardUseCase = Depends(get_room_board_use_case),
):
    try:
        parsed_date = datetime.strptime(date, "%Y-%m-%d")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="date format must be YYYY-MM-DD") from exc

    try:
        board = use_case.execute(room_id=room_id, date=parsed_date)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    def to_reservation(item):
        if item is None:
            return None
        return ReservationResponse(
            id=item.id,
            room_id=item.room_id,
            reserver_name=item.reserver_name,
            team_name=item.team_name,
            purpose=item.purpose,
            start_at=item.start_at,
            end_at=item.end_at,
            created_at=item.created_at,
            cancelled_at=item.cancelled_at,
        )

    return RoomBoardResponse(
        room_id=board.room_id,
        room_name=board.room_name,
        location=board.location,
        floor=board.floor,
        status=board.status,
        now_reservation=to_reservation(board.now_reservation),
        next_reservation=to_reservation(board.next_reservation),
        today_reservations=[to_reservation(item) for item in board.today_reservations],
    )
