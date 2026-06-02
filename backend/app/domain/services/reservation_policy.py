from datetime import datetime

from app.domain.entities.reservation import Reservation


class ReservationPolicy:
    @staticmethod
    def validate_time_range(start_at: datetime, end_at: datetime) -> None:
        if start_at >= end_at:
            raise ValueError("start_at must be earlier than end_at")

    @staticmethod
    def has_overlap(
        start_at: datetime,
        end_at: datetime,
        existing: list[Reservation],
    ) -> bool:
        for reservation in existing:
            if reservation.is_cancelled:
                continue
            # [start, end) 기준으로 충돌 검사
            if start_at < reservation.end_at and end_at > reservation.start_at:
                return True
        return False
