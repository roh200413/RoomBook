from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.application.use_cases.get_dashboard import GetDashboardUseCase
from app.application.use_cases.manage_rooms import (
    CreateRoomCommand,
    ManageRoomsUseCase,
    UpdateRoomCommand,
)
from app.container import (
    get_dashboard_use_case,
    get_manage_rooms_use_case,
    verify_admin_pin,
)
from app.infrastructure.db.models import ReservationAuditLogModel, ReservationModel, RoomModel
from app.infrastructure.db.session import get_db
from app.presentation.api.v1.routers.reservations import get_client_ip, write_reservation_log
from app.presentation.schemas.admin import (
    AdminRoomsResponse,
    AdminReservationResponse,
    CreateRoomRequest,
    DashboardResponse,
    ReservationAuditLogResponse,
    RoomOccupancyResponse,
    UpdateRoomRequest,
)
from app.presentation.schemas.room import RoomResponse

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(verify_admin_pin)])


def to_admin_reservation_response(item: ReservationModel, room_name: str | None = None) -> AdminReservationResponse:
    return AdminReservationResponse(
        id=item.id,
        room_id=item.room_id,
        room_name=room_name,
        reserver_name=item.reserver_name,
        team_name=item.team_name,
        purpose=item.purpose,
        start_at=item.start_at,
        end_at=item.end_at,
        created_at=item.created_at,
        cancelled_at=item.cancelled_at,
        created_ip=item.created_ip,
        cancelled_ip=item.cancelled_ip,
    )


@router.get("/dashboard", response_model=DashboardResponse)
def get_dashboard(
    date: str = Query(..., description="YYYY-MM-DD"),
    use_case: GetDashboardUseCase = Depends(get_dashboard_use_case),
):
    try:
        parsed_date = datetime.strptime(date, "%Y-%m-%d")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="date format must be YYYY-MM-DD") from exc

    result = use_case.execute(parsed_date)
    return DashboardResponse(
        total_rooms=result.total_rooms,
        active_rooms=result.active_rooms,
        today_reservations=result.today_reservations,
        in_use_rooms=result.in_use_rooms,
        occupancy_by_room=[
            RoomOccupancyResponse(
                room_id=item.room_id,
                room_name=item.room_name,
                is_active=item.is_active,
                has_now=item.has_now,
                total_today=item.total_today,
            )
            for item in result.occupancy_by_room
        ],
    )


@router.get("/reservation-logs", response_model=list[ReservationAuditLogResponse])
def list_reservation_logs(
    limit: int = Query(default=50, ge=1, le=200),
    reservation_id: str | None = Query(default=None),
    action: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    conditions = []
    if reservation_id:
        conditions.append(ReservationAuditLogModel.reservation_id == reservation_id)
    if action and action != "all":
        conditions.append(ReservationAuditLogModel.action == action)

    stmt = select(ReservationAuditLogModel)
    if conditions:
        stmt = stmt.where(and_(*conditions))
    stmt = stmt.order_by(ReservationAuditLogModel.created_at.desc(), ReservationAuditLogModel.id.desc()).limit(limit)

    return [
        ReservationAuditLogResponse(
            id=item.id,
            reservation_id=item.reservation_id,
            room_id=item.room_id,
            action=item.action,
            reserver_name=item.reserver_name,
            team_name=item.team_name,
            purpose=item.purpose,
            start_at=item.start_at,
            end_at=item.end_at,
            client_ip=item.client_ip,
            user_agent=item.user_agent,
            detail=item.detail,
            created_at=item.created_at,
        )
        for item in db.scalars(stmt).all()
    ]


@router.get("/reservations", response_model=list[AdminReservationResponse])
def list_admin_reservations(
    date: str = Query(..., description="YYYY-MM-DD"),
    room_id: int | None = Query(default=None),
    include_cancelled: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    try:
        day_start = datetime.strptime(date, "%Y-%m-%d")
        day_end = day_start + timedelta(days=1)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="date format must be YYYY-MM-DD") from exc

    conditions = [
        ReservationModel.start_at < day_end,
        ReservationModel.end_at > day_start,
    ]
    if room_id is not None:
        conditions.append(ReservationModel.room_id == room_id)
    if not include_cancelled:
        conditions.append(ReservationModel.cancelled_at.is_(None))

    stmt = (
        select(ReservationModel, RoomModel.name)
        .join(RoomModel, RoomModel.id == ReservationModel.room_id, isouter=True)
        .where(and_(*conditions))
        .order_by(ReservationModel.start_at.asc(), ReservationModel.created_at.asc())
    )
    return [to_admin_reservation_response(item, room_name) for item, room_name in db.execute(stmt).all()]


@router.patch("/reservations/{reservation_id}/cancel", response_model=AdminReservationResponse)
def cancel_admin_reservation(
    request: Request,
    reservation_id: str,
    db: Session = Depends(get_db),
):
    reservation = db.get(ReservationModel, reservation_id)
    if reservation is None:
        raise HTTPException(status_code=404, detail="reservation not found")
    if reservation.cancelled_at is not None:
        raise HTTPException(status_code=400, detail="reservation already cancelled")

    reservation.cancelled_at = datetime.now()
    reservation.cancelled_ip = get_client_ip(request)
    db.commit()
    db.refresh(reservation)

    write_reservation_log(
        db,
        action="admin_cancelled",
        request=request,
        reservation_id=reservation.id,
        room_id=reservation.room_id,
        reserver_name=reservation.reserver_name,
        team_name=reservation.team_name,
        purpose=reservation.purpose,
        start_at=reservation.start_at,
        end_at=reservation.end_at,
        detail="reservation cancelled by admin",
    )

    room_name = db.scalars(select(RoomModel.name).where(RoomModel.id == reservation.room_id)).first()
    return to_admin_reservation_response(reservation, room_name)


@router.get("/rooms", response_model=AdminRoomsResponse)
def list_all_rooms(use_case: ManageRoomsUseCase = Depends(get_manage_rooms_use_case)):
    rooms = use_case.list_all()
    return AdminRoomsResponse(
        rooms=[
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
    )


@router.post("/rooms", response_model=RoomResponse)
def create_room(
    body: CreateRoomRequest,
    use_case: ManageRoomsUseCase = Depends(get_manage_rooms_use_case),
):
    created = use_case.create(
        CreateRoomCommand(
            name=body.name,
            location=body.location,
            floor=body.floor,
            capacity=body.capacity,
            map_x=body.map_x,
            map_y=body.map_y,
            floorplan_id=body.floorplan_id,
            floorplan_name=body.floorplan_name,
            tablet_width=body.tablet_width,
            tablet_height=body.tablet_height,
        )
    )
    return RoomResponse(
        id=created.id,
        name=created.name,
        location=created.location,
        floor=created.floor,
        capacity=created.capacity,
        map_x=created.map_x,
        map_y=created.map_y,
        floorplan_id=created.floorplan_id,
        floorplan_name=created.floorplan_name,
        tablet_width=created.tablet_width,
        tablet_height=created.tablet_height,
        is_active=created.is_active,
    )


@router.patch("/rooms/{room_id}", response_model=RoomResponse)
def update_room(
    room_id: int,
    body: UpdateRoomRequest,
    use_case: ManageRoomsUseCase = Depends(get_manage_rooms_use_case),
):
    try:
        updated = use_case.update(
            UpdateRoomCommand(
                room_id=room_id,
                name=body.name,
                location=body.location,
                floor=body.floor,
                capacity=body.capacity,
                map_x=body.map_x,
                map_y=body.map_y,
                floorplan_id=body.floorplan_id,
                floorplan_name=body.floorplan_name,
                tablet_width=body.tablet_width,
                tablet_height=body.tablet_height,
                is_active=body.is_active,
            )
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return RoomResponse(
        id=updated.id,
        name=updated.name,
        location=updated.location,
        floor=updated.floor,
        capacity=updated.capacity,
        map_x=updated.map_x,
        map_y=updated.map_y,
        floorplan_id=updated.floorplan_id,
        floorplan_name=updated.floorplan_name,
        tablet_width=updated.tablet_width,
        tablet_height=updated.tablet_height,
        is_active=updated.is_active,
    )
