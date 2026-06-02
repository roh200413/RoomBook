import { useEffect, useMemo, useState } from "react";
import { FloorPlanMap } from "./FloorPlanMap";
import { FloorplanPicker } from "./FloorplanPicker";

const TABLET_PRESETS = [
  { label: "1280 x 800", width: 1280, height: 800 },
  { label: "1920 x 1080", width: 1920, height: 1080 },
  { label: "1024 x 768", width: 1024, height: 768 },
  { label: "800 x 1280", width: 800, height: 1280 },
];

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

export function RoomDetail({ room, floorplanOptions = [], onRoomUpdated, onUpdateRoom, onToggleActive }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editForm, setEditForm] = useState(buildEditForm(room));
  const [draftX, setDraftX] = useState(room.map_x ?? 50);
  const [draftY, setDraftY] = useState(room.map_y ?? 50);
  const [positionDirty, setPositionDirty] = useState(false);
  const [savingPosition, setSavingPosition] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);

  function buildEditForm(r) {
    return {
      name: r.name,
      location: r.location,
      capacity: r.capacity,
      floorplan_id: r.floorplan_id ?? "",
      floorplan_name: r.floorplan_name ?? "",
      tablet_width: r.tablet_width ?? 1280,
      tablet_height: r.tablet_height ?? 800,
    };
  }

  useEffect(() => {
    setEditForm(buildEditForm(room));
    setDraftX(room.map_x ?? 50);
    setDraftY(room.map_y ?? 50);
    setPositionDirty(false);
    setEditing(false);
    setCopied(false);
  }, [room.id]);

  const tabletUrl = `${window.location.origin}/?tab=tablet&room=${room.id}&date=${new Date().toISOString().slice(0, 10)}`;

  const ratioText = useMemo(() => {
    const w = Number(room.tablet_width ?? 1280);
    const h = Number(room.tablet_height ?? 800);
    const d = gcd(w, h);
    return `${w / d}:${h / d}`;
  }, [room.tablet_width, room.tablet_height]);

  const editRatioText = useMemo(() => {
    const w = Number(editForm.tablet_width || 1280);
    const h = Number(editForm.tablet_height || 800);
    const d = gcd(w, h);
    return `${w / d}:${h / d}`;
  }, [editForm.tablet_width, editForm.tablet_height]);

  const selectedFloorplanName = room.floorplan_name || floorplanOptions.find((item) => item.id === room.floorplan_id)?.name || "지정 안 됨";

  async function handleToggle() {
    const nextLabel = room.is_active ? "비활성화" : "활성화";
    if (!window.confirm(`${room.name} 회의실을 ${nextLabel}할까요?`)) return;
    setToggling(true);
    setError("");
    try {
      await onToggleActive(room);
    } catch (err) {
      setError(err.message ?? String(err));
    } finally {
      setToggling(false);
    }
  }

  function handleMapClick(x, y) {
    setDraftX(x);
    setDraftY(y);
    setPositionDirty(true);
  }

  function handleResetPosition() {
    setDraftX(room.map_x ?? 50);
    setDraftY(room.map_y ?? 50);
    setPositionDirty(false);
  }

  function applyTabletPreset(preset) {
    setEditForm((prev) => ({
      ...prev,
      tablet_width: preset.width,
      tablet_height: preset.height,
    }));
  }

  async function handleSavePosition() {
    setSavingPosition(true);
    setError("");
    try {
      await onUpdateRoom(room.id, {
        name: room.name,
        location: room.location,
        floor: "space",
        capacity: room.capacity,
        map_x: draftX,
        map_y: draftY,
        floorplan_id: room.floorplan_id,
        floorplan_name: room.floorplan_name,
        is_active: room.is_active,
        tablet_width: room.tablet_width ?? 1280,
        tablet_height: room.tablet_height ?? 800,
      });
      setPositionDirty(false);
      onRoomUpdated();
    } catch (err) {
      setError(err.message ?? String(err));
    } finally {
      setSavingPosition(false);
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await onUpdateRoom(room.id, {
        name: editForm.name,
        location: editForm.location,
        floor: "space",
        capacity: Number(editForm.capacity),
        map_x: draftX,
        map_y: draftY,
        floorplan_id: editForm.floorplan_id || null,
        floorplan_name: editForm.floorplan_name || null,
        is_active: room.is_active,
        tablet_width: Number(editForm.tablet_width),
        tablet_height: Number(editForm.tablet_height),
      });
      setEditing(false);
      setPositionDirty(false);
      onRoomUpdated();
    } catch (err) {
      setError(err.message ?? String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(tabletUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("태블릿 URL 복사에 실패했습니다.");
    }
  }

  function startFloorplanEdit() {
    setEditing(true);
    window.setTimeout(() => {
      document.querySelector(".room-floorplan-edit-anchor")?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 0);
  }

  return (
    <div className="room-detail">
      {/* ── 상단 헤더 ── */}
      <div className="room-detail-header">
        <div className="room-detail-title">
          <h2>{room.name}</h2>
          <p className="sub">{room.location} · {room.capacity}명</p>
        </div>
        <div className="room-detail-actions">
          <span className={`badge ${room.is_active ? "badge-active" : "badge-inactive"}`}>
            {room.is_active ? "활성" : "비활성"}
          </span>
          <button type="button" className="btn-toggle" onClick={handleToggle} disabled={toggling}>
            {toggling ? "처리 중…" : room.is_active ? "비활성화" : "활성화"}
          </button>
        </div>
      </div>

      {error ? <p className="error">{error}</p> : null}

      {/* ── 본문 ── */}
      <div className="room-detail-body">
        {/* 왼쪽: 도면 */}
        <div className="room-detail-map-col">
          <div className="panel room-detail-map-panel">
            <div className="admin-panel-head">
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 600 }}>도면 위치</h3>
              {positionDirty && (
                <div className="room-position-actions">
                  <button
                    type="button"
                    onClick={handleResetPosition}
                    disabled={savingPosition}
                  >
                    되돌리기
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleSavePosition}
                    disabled={savingPosition}
                  >
                    {savingPosition ? "저장 중…" : "위치 저장"}
                  </button>
                </div>
              )}
            </div>
            <FloorPlanMap
              floor="space"
              draftX={draftX}
              draftY={draftY}
              onMapClick={handleMapClick}
              selectedFloorplanId={editing ? editForm.floorplan_id : room.floorplan_id}
            />
          </div>
        </div>

        {/* 오른쪽: 정보 + 태블릿 */}
        <div className="room-detail-info-col">
          {/* 회의실 정보 */}
          <article className="panel">
            <div className="admin-panel-head">
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 600 }}>회의실 정보</h3>
              {!editing && (
                <button type="button" style={{ height: "30px", fontSize: "13px", padding: "0 var(--sp-sm)" }} onClick={() => setEditing(true)}>수정</button>
              )}
            </div>

            {editing ? (
              <form className="form-grid" onSubmit={handleSave} style={{ marginTop: "var(--sp-sm)" }}>
                <label>
                  회의실명
                  <input
                    value={editForm.name}
                    onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                    required
                  />
                </label>
                <label>
                  위치 설명
                  <input
                    value={editForm.location}
                    onChange={(e) => setEditForm((p) => ({ ...p, location: e.target.value }))}
                    required
                  />
                </label>
                <label>
                  수용 인원
                  <input
                    type="number" min="1" max="200"
                    value={editForm.capacity}
                    onChange={(e) => setEditForm((p) => ({ ...p, capacity: e.target.value }))}
                    required
                  />
                </label>
                <div className="form-field-full">
                  <div className="field-label-row room-floorplan-edit-anchor">
                    <span>도면</span>
                    <small>선택사항</small>
                  </div>
                  <FloorplanPicker
                    value={editForm.floorplan_id}
                    items={floorplanOptions}
                    compact
                    onChange={(selected) => setEditForm((p) => ({
                      ...p,
                      floorplan_id: selected.id ?? "",
                      floorplan_name: selected.name ?? "",
                    }))}
                  />
                </div>
                <div className="tablet-preset-row">
                  <span>태블릿 프리셋</span>
                  <div>
                    {TABLET_PRESETS.map((preset) => (
                      <button key={preset.label} type="button" onClick={() => applyTabletPreset(preset)}>
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label>
                  태블릿 너비
                  <input
                    type="number" min="600" max="3840"
                    value={editForm.tablet_width}
                    onChange={(e) => setEditForm((p) => ({ ...p, tablet_width: e.target.value }))}
                    required
                  />
                </label>
                <label>
                  태블릿 높이
                  <input
                    type="number" min="400" max="2160"
                    value={editForm.tablet_height}
                    onChange={(e) => setEditForm((p) => ({ ...p, tablet_height: e.target.value }))}
                    required
                  />
                </label>
                <p className="tablet-edit-summary">현재 입력 비율: {editRatioText}</p>
                <div style={{ display: "flex", gap: "8px", gridColumn: "1 / -1", marginTop: "4px" }}>
                  <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={saving}>
                    {saving ? "저장 중…" : "저장"}
                  </button>
                  <button type="button" style={{ flex: 1 }} onClick={() => { setEditing(false); setEditForm(buildEditForm(room)); }}>
                    취소
                  </button>
                </div>
              </form>
            ) : (
              <>
              <dl className="room-info-dl" style={{ marginTop: "var(--sp-sm)" }}>
                <dt>이름</dt><dd>{room.name}</dd>
                <dt>위치</dt><dd>{room.location}</dd>
                <dt>수용 인원</dt><dd>{room.capacity}명</dd>
                <dt>도면</dt><dd>{selectedFloorplanName}</dd>
                <dt>지도 좌표</dt><dd>X {draftX}% / Y {draftY}%</dd>
                <dt>상태</dt>
                <dd>
                  <span className={`badge ${room.is_active ? "badge-active" : "badge-inactive"}`}>
                    {room.is_active ? "활성" : "비활성"}
                  </span>
                </dd>
              </dl>
              {!room.floorplan_id ? (
                <div className="room-floorplan-empty-callout">
                  <div>
                    <strong>도면이 아직 연결되지 않았습니다.</strong>
                    <span>바로 수정 모드에서 보유 도면을 선택하고 저장할 수 있습니다.</span>
                  </div>
                  <button type="button" className="btn-primary" onClick={startFloorplanEdit}>
                    도면 연결하기
                  </button>
                </div>
              ) : null}
              </>
            )}
          </article>

          {/* 태블릿 관리 */}
          <article className="panel">
            <div className="admin-panel-head">
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 600 }}>태블릿</h3>
            </div>
            <dl className="room-info-dl" style={{ marginTop: "var(--sp-sm)" }}>
              <dt>규격</dt><dd>{room.tablet_width ?? 1280} × {room.tablet_height ?? 800}</dd>
              <dt>비율</dt><dd>{ratioText}</dd>
              <dt>방향</dt><dd>{(room.tablet_width ?? 1280) >= (room.tablet_height ?? 800) ? "가로형" : "세로형"}</dd>
            </dl>
            <div className="tablet-quick-actions">
              <a href={tabletUrl} target="_blank" rel="noreferrer" className="tablet-open-link">
                태블릿 열기
              </a>
              <button type="button" style={{ height: "34px", fontSize: "13px" }} onClick={handleCopyUrl}>
                {copied ? "복사됨 ✓" : "URL 복사"}
              </button>
            </div>
            <p style={{ margin: "var(--sp-xs) 0 0", fontSize: "12px", color: "var(--muted)", wordBreak: "break-all", lineHeight: 1.5 }}>
              {tabletUrl}
            </p>
          </article>
        </div>
      </div>
    </div>
  );
}
