import { useEffect, useState } from "react";
import { fetchFloorplans } from "../api";

const STATIC_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1").replace("/api/v1", "");
function toAssetUrl(url) { return url ? `${STATIC_BASE}${url}` : null; }

/**
 * 순수 위치 선택 지도 — 도면 관리 없음.
 * 활성 도면 이미지 위에서 클릭해 좌표를 반환한다.
 */
export function FloorPlanMap({ floor, draftX, draftY, onMapClick, selectedFloorplanId }) {
  const [imageUrl, setImageUrl] = useState(null);

  useEffect(() => {
    if (!floor) { setImageUrl(null); return; }
    fetchFloorplans(floor, { allowFallback: false })
      .then(data => {
        const selected =
          selectedFloorplanId
            ? (data.items || []).find(i => String(i.id) === String(selectedFloorplanId))
            : null;
        const active =
          selected ||
          (data.items || []).find(i => i.id === data.active_id) ||
          data.items?.[0] ||
          null;
        setImageUrl(active ? toAssetUrl(active.url) : null);
      })
      .catch(() => setImageUrl(null));
  }, [floor, selectedFloorplanId]);

  function handleClick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    onMapClick?.(x, y);
  }

  function handleKeyDown(e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onMapClick?.(50, 50);
  }

  return (
    <div className="floorplan-picker">
      <div
        className="map"
        onClick={handleClick}
        role="button"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        aria-label="회의실 위치 선택"
      >
        {imageUrl
          ? <img src={imageUrl} alt="공간 도면" className="floorplan-img" draggable={false} />
          : <span className="map-placeholder">도면 없음 — 도면 관리에서 업로드하세요</span>
        }
        <span
          className="dot draft"
          style={{ left: `${draftX ?? 50}%`, top: `${draftY ?? 50}%` }}
          title="신규 위치"
        />
      </div>
      <div className="floorplan-meta">
        <div className="floorplan-coordinates">X {draftX ?? 50}% / Y {draftY ?? 50}%</div>
      </div>
    </div>
  );
}
