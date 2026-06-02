from pathlib import Path

from pydantic import BaseModel

BACKEND_DIR = Path(__file__).parent.parent
STATIC_DIR = BACKEND_DIR / "static"
FLOORPLAN_DIR = STATIC_DIR / "floorplans"


class Settings(BaseModel):
    app_name: str = "DeepReservation API"
    database_url: str = "sqlite:///./deep_reservation.db"
    api_prefix: str = "/api/v1"
    admin_pin: str = "1234"


settings = Settings()
