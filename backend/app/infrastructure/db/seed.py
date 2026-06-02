from sqlalchemy import select
from sqlalchemy.orm import Session

from app.infrastructure.db.models import RoomModel


def seed_rooms(db: Session) -> None:
    existing = db.scalars(select(RoomModel.id)).first()
    if existing is not None:
        return

    initial_rooms = [
        RoomModel(name="A-101", location="East Wing", floor="1F", capacity=8, map_x=22, map_y=34, is_active=True),
        RoomModel(name="A-102", location="West Wing", floor="1F", capacity=6, map_x=48, map_y=52, is_active=True),
        RoomModel(name="B-201", location="North Hall", floor="2F", capacity=12, map_x=72, map_y=30, is_active=True),
    ]
    db.add_all(initial_rooms)
    db.commit()
