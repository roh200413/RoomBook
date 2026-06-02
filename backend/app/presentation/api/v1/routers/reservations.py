from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.application.use_cases.cancel_reservation import (
    CancelReservationCommand,
    CancelReservationUseCase,
)
from app.application.use_cases.create_reservation import (
    CreateReservationCommand,
    CreateReservationUseCase,
)
from app.application.use_cases.list_range_reservations import ListRangeReservationsUseCase
from app.application.use_cases.list_reservations import ListReservationsUseCase
from app.container import (
    get_cancel_reservation_use_case,
    get_create_reservation_use_case,
    get_list_range_reservations_use_case,
    get_list_reservations_use_case,
)
from app.infrastructure.db.models import ReservationAuditLogModel
from app.infrastructure.db.models import ReservationModel
from app.infrastructure.db.session import get_db
from app.presentation.schemas.reservation import (
    CancelReservationRequest,
    CreateReservationRequest,
    ReservationResponse,
)

router = APIRouter(prefix="/reservations", tags=["reservations"])


def get_client_ip(request: Request) -> str | None:
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    return request.client.host if request.client else None


def write_reservation_log(
    db: Session,
    *,
    action: str,
    request: Request,
    reservation_id: str | None = None,
    room_id: int | None = None,
    reserver_name: str | None = None,
    team_name: str | None = None,
    purpose: str | None = None,
    start_at: datetime | None = None,
    end_at: datetime | None = None,
    detail: str | None = None,
) -> None:
    db.add(
        ReservationAuditLogModel(
            reservation_id=reservation_id,
            room_id=room_id,
            action=action,
            reserver_name=(reserver_name or "")[:80] or None,
            team_name=(team_name or "")[:80] or None,
            purpose=(purpose or "")[:255] or None,
            start_at=start_at,
            end_at=end_at,
            client_ip=get_client_ip(request),
            user_agent=(request.headers.get("user-agent") or "")[:255] or None,
            detail=(detail or "")[:255] or None,
            created_at=datetime.now(),
        )
    )
    db.commit()


@router.get("/range", response_model=list[ReservationResponse])
def list_reservations_range(
    start_date: str = Query(..., description="YYYY-MM-DD"),
    end_date: str = Query(..., description="YYYY-MM-DD"),
    use_case: ListRangeReservationsUseCase = Depends(get_list_range_reservations_use_case),
):
    try:
        start = datetime.strptime(start_date, "%Y-%m-%d")
        end = datetime.strptime(end_date, "%Y-%m-%d").replace(hour=23, minute=59, second=59)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="date format must be YYYY-MM-DD") from exc

    reservations = use_case.execute(start=start, end=end)
    return [
        ReservationResponse(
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
        for item in reservations
    ]


@router.get("", response_model=list[ReservationResponse])
def list_reservations(
    room_id: int = Query(..., description="회의실 ID"),
    date: str = Query(..., description="YYYY-MM-DD"),
    use_case: ListReservationsUseCase = Depends(get_list_reservations_use_case),
):
    try:
        parsed_date = datetime.strptime(date, "%Y-%m-%d")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="date format must be YYYY-MM-DD") from exc

    reservations = use_case.execute(room_id=room_id, date=parsed_date)
    return [
        ReservationResponse(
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
        for item in reservations
    ]


@router.post("", response_model=ReservationResponse, status_code=status.HTTP_201_CREATED)
def create_reservation(
    request: Request,
    body: CreateReservationRequest,
    use_case: CreateReservationUseCase = Depends(get_create_reservation_use_case),
    db: Session = Depends(get_db),
):
    try:
        reservation = use_case.execute(
            CreateReservationCommand(
                room_id=body.room_id,
                reserver_name=body.reserver_name,
                team_name=body.team_name,
                purpose=body.purpose,
                start_at=body.start_at,
                end_at=body.end_at,
                pin=body.pin,
                client_ip=get_client_ip(request),
            )
        )
    except ValueError as exc:
        write_reservation_log(
            db,
            action="create_failed",
            request=request,
            room_id=body.room_id,
            reserver_name=body.reserver_name,
            team_name=body.team_name,
            purpose=body.purpose,
            start_at=body.start_at,
            end_at=body.end_at,
            detail=str(exc),
        )
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    write_reservation_log(
        db,
        action="created",
        request=request,
        reservation_id=reservation.id,
        room_id=reservation.room_id,
        reserver_name=reservation.reserver_name,
        team_name=reservation.team_name,
        purpose=reservation.purpose,
        start_at=reservation.start_at,
        end_at=reservation.end_at,
        detail="reservation created",
    )

    return ReservationResponse(
        id=reservation.id,
        room_id=reservation.room_id,
        reserver_name=reservation.reserver_name,
        team_name=reservation.team_name,
        purpose=reservation.purpose,
        start_at=reservation.start_at,
        end_at=reservation.end_at,
        created_at=reservation.created_at,
        cancelled_at=reservation.cancelled_at,
    )


@router.delete("/{reservation_id}", response_model=ReservationResponse)
def cancel_reservation(
    request: Request,
    reservation_id: str,
    body: CancelReservationRequest,
    use_case: CancelReservationUseCase = Depends(get_cancel_reservation_use_case),
    db: Session = Depends(get_db),
):
    try:
        reservation = use_case.execute(
            CancelReservationCommand(
                reservation_id=reservation_id,
                pin=body.pin,
                client_ip=get_client_ip(request),
            )
        )
    except ValueError as exc:
        existing = db.get(ReservationModel, reservation_id)
        write_reservation_log(
            db,
            action="cancel_failed",
            request=request,
            reservation_id=reservation_id,
            room_id=existing.room_id if existing else None,
            reserver_name=existing.reserver_name if existing else None,
            team_name=existing.team_name if existing else None,
            purpose=existing.purpose if existing else None,
            start_at=existing.start_at if existing else None,
            end_at=existing.end_at if existing else None,
            detail=str(exc),
        )
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    write_reservation_log(
        db,
        action="cancelled",
        request=request,
        reservation_id=reservation.id,
        room_id=reservation.room_id,
        reserver_name=reservation.reserver_name,
        team_name=reservation.team_name,
        purpose=reservation.purpose,
        start_at=reservation.start_at,
        end_at=reservation.end_at,
        detail="reservation cancelled",
    )

    return ReservationResponse(
        id=reservation.id,
        room_id=reservation.room_id,
        reserver_name=reservation.reserver_name,
        team_name=reservation.team_name,
        purpose=reservation.purpose,
        start_at=reservation.start_at,
        end_at=reservation.end_at,
        created_at=reservation.created_at,
        cancelled_at=reservation.cancelled_at,
    )
