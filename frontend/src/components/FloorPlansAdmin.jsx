import { useEffect, useRef, useState } from "react";
import { activateFloorplan, deleteFloorplan, fetchFloorplans, uploadFloorplan } from "../api";

const SPACE_ID = "space";
const STATIC_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1").replace("/api/v1", "");
function toAssetUrl(url) { return url ? `${STATIC_BASE}${url}` : null; }

function formatDate(iso) {
  if (!iso) return "기본 도면";
  return new Date(iso).toLocaleString("ko-KR", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  });
}

/**
 * 전체 공간 도면 라이브러리: 업로드 · 활성화 · 삭제.
 */
export function FloorPlansAdmin({ adminPin = "", onChanged, onNotice }) {
  const [plans, setPlans] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [workingId, setWorkingId] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!lightbox) return;
    function onKey(e) { if (e.key === "Escape") setLightbox(null); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  async function loadPlans() {
    setLoading(true);
    setError("");
    try {
      const data = await fetchFloorplans(SPACE_ID, { allowFallback: false });
      setPlans(data.items || []);
      setActiveId(data.active_id || null);
    } catch (e) {
      setError("도면 정보를 불러오지 못했습니다. 백엔드 서버가 실행 중인지 확인해주세요.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadPlans(); }, []);

  async function handleFile(file) {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      await uploadFloorplan(SPACE_ID, file, adminPin, file.name.replace(/\.[^.]+$/, ""));
      await loadPlans();
      await onChanged?.();
      onNotice?.("공간 도면을 업로드했습니다.");
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function handleActivate(id) {
    if (!window.confirm("이 도면을 운영 도면으로 변경할까요? 기존 회의실 좌표가 새 도면과 어긋날 수 있습니다.")) return;
    setWorkingId(id);
    setError("");
    try {
      await activateFloorplan(SPACE_ID, id, adminPin);
      setActiveId(id);
      await onChanged?.();
      onNotice?.("운영 도면을 변경했습니다.");
    } catch (e) {
      setError(e.message);
    } finally {
      setWorkingId("");
    }
  }

  async function handleDelete(id) {
    if (!window.confirm("이 도면을 삭제할까요? 삭제한 도면은 되돌릴 수 없습니다.")) return;
    setWorkingId(id);
    setError("");
    try {
      await deleteFloorplan(SPACE_ID, id, adminPin);
      await loadPlans();
      await onChanged?.();
      onNotice?.("도면을 삭제했습니다.");
    } catch (e) {
      setError(e.message);
    } finally {
      setWorkingId("");
    }
  }

  return (
    <div className="fp-admin">
      {error && <p className="error">{error}</p>}

      <div
        className={`fp-upload-zone${dragOver ? " drag-over" : ""}${uploading ? " uploading" : ""}`}
        onClick={() => !uploading && fileRef.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleFile(f);
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          style={{ display: "none" }}
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />
        <span className="fp-upload-icon">{uploading ? "⟳" : "↑"}</span>
        <p className="fp-upload-text">
          {uploading ? "업로드 중…" : "클릭하거나 파일을 드래그해 공간 도면 추가"}
        </p>
        <p className="sub">PNG · JPG · WEBP · SVG</p>
      </div>

      {loading && (
        <p className="sub" style={{ textAlign: "center", padding: "32px 0" }}>불러오는 중…</p>
      )}
      {!loading && plans.length === 0 && (
        <div className="fp-empty">
          <p>등록된 공간 도면이 없습니다. 위에서 업로드하세요.</p>
        </div>
      )}
      {!loading && plans.length > 0 && (
        <div className="fp-card-grid">
          {plans.map(plan => {
            const isActive = plan.id === activeId;
            const isBusy = workingId === plan.id;
            const thumb = toAssetUrl(plan.url);
            return (
              <article key={plan.id} className={`fp-card${isActive ? " fp-card-active" : ""}`}>
                <div
                  className="fp-thumb fp-thumb-clickable"
                  onClick={() => thumb && setLightbox({ url: thumb, name: plan.name })}
                  title={thumb ? "클릭해서 크게 보기" : undefined}
                >
                  {thumb
                    ? <img src={thumb} alt={plan.name} className="fp-thumb-img" />
                    : <div className="fp-thumb-empty" />
                  }
                  {isActive && <span className="fp-active-badge">활성</span>}
                  {thumb && <span className="fp-thumb-zoom">⤢</span>}
                </div>
                <div className="fp-card-body">
                  <strong className="fp-card-name">{plan.name}</strong>
                  <p className="fp-card-date sub">{formatDate(plan.uploaded_at)}</p>
                  <div className="fp-card-actions">
                    <button
                      type="button"
                      className={`fp-btn${isActive ? " fp-btn-in-use" : " fp-btn-activate"}`}
                      onClick={() => !isActive && handleActivate(plan.id)}
                      disabled={isActive || !!isBusy}
                    >
                      {isBusy && !isActive ? "처리 중…" : isActive ? "사용 중" : "활성화"}
                    </button>
                    <button
                      type="button"
                      className="fp-btn fp-btn-delete"
                      onClick={() => handleDelete(plan.id)}
                      disabled={!!isBusy}
                    >
                      {isBusy ? "처리 중…" : "삭제"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {lightbox && (
        <div
          className="fp-lightbox-backdrop"
          onClick={() => setLightbox(null)}
          onKeyDown={(e) => e.key === "Escape" && setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.name}
          tabIndex={-1}
        >
          <div className="fp-lightbox-box" onClick={(e) => e.stopPropagation()}>
            <div className="fp-lightbox-header">
              <span className="fp-lightbox-title">{lightbox.name}</span>
              <button
                type="button"
                className="fp-lightbox-close"
                onClick={() => setLightbox(null)}
                aria-label="닫기"
              >
                ✕
              </button>
            </div>
            <div className="fp-lightbox-body">
              <img src={lightbox.url} alt={lightbox.name} className="fp-lightbox-img" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
