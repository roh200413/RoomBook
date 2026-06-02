from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import FLOORPLAN_DIR, STATIC_DIR, settings
from app.infrastructure.db.base import Base
from app.infrastructure.db.migrations import ensure_reservation_audit_schema, ensure_room_columns
from app.infrastructure.db.seed import seed_rooms
from app.infrastructure.db.session import SessionLocal, engine
from app.presentation.api.v1.routers.admin import router as admin_router
from app.presentation.api.v1.routers.boards import router as boards_router
from app.presentation.api.v1.routers.floorplans import public_router as floorplan_public_router
from app.presentation.api.v1.routers.floorplans import space_public_router as floorplan_space_public_router
from app.presentation.api.v1.routers.floorplans import space_upload_router as floorplan_space_upload_router
from app.presentation.api.v1.routers.floorplans import upload_router as floorplan_upload_router
from app.presentation.api.v1.routers.reservations import router as reservations_router
from app.presentation.api.v1.routers.rooms import router as rooms_router

FLOORPLAN_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title=settings.app_name)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

app.include_router(rooms_router, prefix=settings.api_prefix)
app.include_router(reservations_router, prefix=settings.api_prefix)
app.include_router(admin_router, prefix=settings.api_prefix)
app.include_router(boards_router, prefix=settings.api_prefix)
app.include_router(floorplan_upload_router, prefix=settings.api_prefix)
app.include_router(floorplan_public_router, prefix=settings.api_prefix)
app.include_router(floorplan_space_upload_router, prefix=settings.api_prefix)
app.include_router(floorplan_space_public_router, prefix=settings.api_prefix)


@app.on_event("startup")
def startup_event() -> None:
    Base.metadata.create_all(bind=engine)
    ensure_room_columns(engine)
    ensure_reservation_audit_schema(engine)
    db = SessionLocal()
    try:
        seed_rooms(db)
    finally:
        db.close()


@app.get("/")
def health_check():
    return {"status": "ok", "service": settings.app_name}
