import json
import shutil
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.config import FLOORPLAN_DIR
from app.container import verify_admin_pin

ALLOWED_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".svg"}
MANIFEST_PATH = FLOORPLAN_DIR / "manifest.json"

upload_router = APIRouter(prefix="/admin/floors", tags=["floorplans"])
public_router = APIRouter(prefix="/floors", tags=["floorplans"])
space_upload_router = APIRouter(prefix="/admin/floorplans", tags=["floorplans"])
space_public_router = APIRouter(prefix="/floorplans", tags=["floorplans"])
DEFAULT_SPACE = "space"


def _floor_key(floor: str) -> str:
    return "".join(c for c in floor if c.isalnum() or c in "-_").lower()


def _load_manifest() -> dict:
    if not MANIFEST_PATH.exists():
        return {"floors": {}}
    try:
        return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {"floors": {}}


def _save_manifest(manifest: dict) -> None:
    FLOORPLAN_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def _legacy_file(key: str) -> Path | None:
    for ext in ALLOWED_EXTS:
        path = FLOORPLAN_DIR / f"{key}{ext}"
        if path.exists():
            return path
    return None


def _build_item(item_id: str, filename: str, floor: str, display_name: str | None, uploaded_at: str | None) -> dict:
    return {
        "id": item_id,
        "floor": floor,
        "name": display_name or filename,
        "filename": filename,
        "uploaded_at": uploaded_at,
        "url": f"/static/floorplans/{filename}",
    }


def _collect_floorplans(floor: str) -> tuple[list[dict], str | None]:
    key = _floor_key(floor)
    manifest = _load_manifest()
    floor_state = manifest.get("floors", {}).get(key, {})
    items = []

    legacy = _legacy_file(key)
    if legacy is not None:
      items.append(
            _build_item(
                item_id="legacy",
                filename=legacy.name,
                floor=floor,
                display_name="기본 도면",
                uploaded_at=None,
            )
        )

    for item in floor_state.get("items", []):
        file_path = FLOORPLAN_DIR / item["filename"]
        if file_path.exists():
            items.append(
                _build_item(
                    item_id=item["id"],
                    filename=item["filename"],
                    floor=floor,
                    display_name=item.get("name"),
                    uploaded_at=item.get("uploaded_at"),
                )
            )

    active_id = floor_state.get("active_id")
    if not items:
        return [], None
    if active_id and any(item["id"] == active_id for item in items):
        return items, active_id
    return items, items[0]["id"]


def _get_floor_state(manifest: dict, key: str) -> dict:
    floors = manifest.setdefault("floors", {})
    return floors.setdefault(key, {"active_id": None, "items": []})


@upload_router.post("/{floor}/floorplans", dependencies=[Depends(verify_admin_pin)])
async def upload_floorplan(
    floor: str,
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
):
    key = _floor_key(floor)
    if not key:
        raise HTTPException(status_code=400, detail="Invalid floor name")

    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_EXTS:
        suffix = ".png"

    FLOORPLAN_DIR.mkdir(parents=True, exist_ok=True)

    floorplan_id = datetime.now(UTC).strftime("%Y%m%d%H%M%S") + "-" + uuid4().hex[:8]
    filename = f"{key}__{floorplan_id}{suffix}"
    destination = FLOORPLAN_DIR / filename

    with destination.open("wb") as output:
        shutil.copyfileobj(file.file, output)

    manifest = _load_manifest()
    floor_state = _get_floor_state(manifest, key)
    floor_state["items"].append(
        {
            "id": floorplan_id,
            "filename": filename,
            "name": name or Path(file.filename or filename).stem,
            "uploaded_at": datetime.now(UTC).isoformat(),
        }
    )
    floor_state["active_id"] = floorplan_id
    _save_manifest(manifest)

    return {
        "floor": floor,
        "id": floorplan_id,
        "url": f"/static/floorplans/{filename}",
        "active_id": floorplan_id,
    }


@upload_router.patch("/{floor}/floorplans/{floorplan_id}/activate", dependencies=[Depends(verify_admin_pin)])
def activate_floorplan(floor: str, floorplan_id: str):
    key = _floor_key(floor)
    manifest = _load_manifest()
    items, _ = _collect_floorplans(floor)
    if not any(item["id"] == floorplan_id for item in items):
        raise HTTPException(status_code=404, detail="Floorplan not found")

    floor_state = _get_floor_state(manifest, key)
    floor_state["active_id"] = floorplan_id
    _save_manifest(manifest)
    return {"floor": floor, "active_id": floorplan_id}


@upload_router.delete("/{floor}/floorplans/{floorplan_id}", dependencies=[Depends(verify_admin_pin)])
def delete_floorplan(floor: str, floorplan_id: str):
    key = _floor_key(floor)
    manifest = _load_manifest()
    floor_state = _get_floor_state(manifest, key)

    if floorplan_id == "legacy":
        legacy = _legacy_file(key)
        if legacy is None:
            raise HTTPException(status_code=404, detail="Floorplan not found")
        legacy.unlink()
    else:
        target = next((item for item in floor_state.get("items", []) if item["id"] == floorplan_id), None)
        if target is None:
            raise HTTPException(status_code=404, detail="Floorplan not found")
        file_path = FLOORPLAN_DIR / target["filename"]
        if file_path.exists():
            file_path.unlink()
        floor_state["items"] = [item for item in floor_state["items"] if item["id"] != floorplan_id]

    items, active_id = _collect_floorplans(floor)
    floor_state["active_id"] = active_id
    _save_manifest(manifest)
    return {"floor": floor, "active_id": active_id, "count": len(items)}


@public_router.get("/{floor}/floorplans")
def list_floorplans(floor: str):
    items, active_id = _collect_floorplans(floor)
    return {"floor": floor, "active_id": active_id, "items": items}


@public_router.get("/{floor}/floorplan-url")
def get_floorplan_url(floor: str):
    items, active_id = _collect_floorplans(floor)
    active = next((item for item in items if item["id"] == active_id), None)
    return {"url": active["url"] if active else None, "active_id": active_id}


@space_upload_router.post("", dependencies=[Depends(verify_admin_pin)])
async def upload_space_floorplan(
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
):
    return await upload_floorplan(DEFAULT_SPACE, file, name)


@space_upload_router.patch("/{floorplan_id}/activate", dependencies=[Depends(verify_admin_pin)])
def activate_space_floorplan(floorplan_id: str):
    return activate_floorplan(DEFAULT_SPACE, floorplan_id)


@space_upload_router.delete("/{floorplan_id}", dependencies=[Depends(verify_admin_pin)])
def delete_space_floorplan(floorplan_id: str):
    return delete_floorplan(DEFAULT_SPACE, floorplan_id)


@space_public_router.get("")
def list_space_floorplans():
    return list_floorplans(DEFAULT_SPACE)


@space_public_router.get("/active-url")
def get_space_floorplan_url():
    return get_floorplan_url(DEFAULT_SPACE)
