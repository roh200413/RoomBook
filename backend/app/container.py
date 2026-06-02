from fastapi import Depends
from sqlalchemy.orm import Session

from app.application.use_cases.cancel_reservation import CancelReservationUseCase
from app.application.use_cases.create_reservation import CreateReservationUseCase
from app.application.use_cases.get_dashboard import GetDashboardUseCase
from app.application.use_cases.get_room_board import GetRoomBoardUseCase
from app.application.use_cases.list_range_reservations import ListRangeReservationsUseCase
from app.application.use_cases.list_reservations import ListReservationsUseCase
from app.application.use_cases.list_rooms import ListRoomsUseCase
from app.application.use_cases.manage_rooms import ManageRoomsUseCase
from app.infrastructure.db.repositories import (
    SqlAlchemyReservationRepository,
    SqlAlchemyRoomRepository,
)
from app.infrastructure.db.session import get_db


def get_list_rooms_use_case(db: Session = Depends(get_db)) -> ListRoomsUseCase:
    room_repo = SqlAlchemyRoomRepository(db)
    return ListRoomsUseCase(room_repo)


def get_list_reservations_use_case(db: Session = Depends(get_db)) -> ListReservationsUseCase:
    reservation_repo = SqlAlchemyReservationRepository(db)
    return ListReservationsUseCase(reservation_repo)


def get_create_reservation_use_case(db: Session = Depends(get_db)) -> CreateReservationUseCase:
    room_repo = SqlAlchemyRoomRepository(db)
    reservation_repo = SqlAlchemyReservationRepository(db)
    return CreateReservationUseCase(room_repo, reservation_repo)


def get_cancel_reservation_use_case(db: Session = Depends(get_db)) -> CancelReservationUseCase:
    reservation_repo = SqlAlchemyReservationRepository(db)
    return CancelReservationUseCase(reservation_repo)


def get_manage_rooms_use_case(db: Session = Depends(get_db)) -> ManageRoomsUseCase:
    room_repo = SqlAlchemyRoomRepository(db)
    return ManageRoomsUseCase(room_repo)


def get_dashboard_use_case(db: Session = Depends(get_db)) -> GetDashboardUseCase:
    room_repo = SqlAlchemyRoomRepository(db)
    reservation_repo = SqlAlchemyReservationRepository(db)
    return GetDashboardUseCase(room_repo, reservation_repo)


def get_list_range_reservations_use_case(db: Session = Depends(get_db)) -> ListRangeReservationsUseCase:
    reservation_repo = SqlAlchemyReservationRepository(db)
    return ListRangeReservationsUseCase(reservation_repo)


def get_room_board_use_case(db: Session = Depends(get_db)) -> GetRoomBoardUseCase:
    room_repo = SqlAlchemyRoomRepository(db)
    reservation_repo = SqlAlchemyReservationRepository(db)
    return GetRoomBoardUseCase(room_repo, reservation_repo)


def verify_admin_pin() -> None:
    # MVP phase: admin authentication is intentionally disabled.
    return None
