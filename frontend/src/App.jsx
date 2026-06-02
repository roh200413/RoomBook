import { useEffect, useMemo, useRef, useState } from "react";
import {
  checkApiHealth,
  cancelReservation,
  createReservation,
  fetchFloorplans,
  fetchReservations,
  fetchRoomBoard,
  fetchRooms,
} from "./api";
import { CalendarView } from "./components/CalendarView";

const SPACE_ID = "space";
const STATIC_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1").replace("/api/v1", "");
const PUBLIC_TABS = [
  { id: "reservation", label: "예약", hint: "바로 등록" },
  { id: "calendar", label: "캘린더", hint: "전체 일정" },
  { id: "board", label: "회의실 보드", hint: "현황/태블릿" },
];

const SUPPORTED_TABS = [...PUBLIC_TABS.map((item) => item.id), "tablet"];
const QUICK_SLOT_START_MINUTES = 8 * 60;
const QUICK_SLOT_END_MINUTES = 22 * 60;
const QUICK_SLOT_STEP_MINUTES = 30;
const QUICK_TIME_SLOTS = Array.from(
  { length: (QUICK_SLOT_END_MINUTES - QUICK_SLOT_START_MINUTES) / QUICK_SLOT_STEP_MINUTES },
  (_, index) => QUICK_SLOT_START_MINUTES + index * QUICK_SLOT_STEP_MINUTES
);
const PURPOSE_PRESETS = ["팀 회의", "고객 미팅", "면접", "집중 작업", "교육", "장비 점검"];
const DURATION_PRESETS = [
  { label: "30분", minutes: 30 },
  { label: "1시간", minutes: 60 },
  { label: "2시간", minutes: 120 },
];
const SAVED_IDENTITY_KEY = "deep-reservation.identity";
const ROOM_DRAWER_WIDTH = 292;
const ROOM_DRAWER_TRIGGER = 80;

function dateStringFromDate(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function todayDateString() {
  return dateStringFromDate(new Date());
}

function addDaysToDateString(value, days) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + days);
  return dateStringFromDate(date);
}

function toLocalTimeValue(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function minutesToTimeValue(totalMinutes) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(Math.floor(totalMinutes / 60))}:${pad(totalMinutes % 60)}`;
}

function timeValueToMinutes(value) {
  const [hours, minutes] = String(value || "00:00").split(":").map(Number);
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

function roundUpToNextSlot(date) {
  const rounded = new Date(date);
  const nextSlot = Math.ceil((rounded.getMinutes() + 1) / QUICK_SLOT_STEP_MINUTES) * QUICK_SLOT_STEP_MINUTES;
  rounded.setSeconds(0, 0);
  if (nextSlot >= 60) {
    rounded.setHours(rounded.getHours() + 1, 0, 0, 0);
  } else {
    rounded.setMinutes(nextSlot, 0, 0);
  }
  return rounded;
}

function readSavedReservationIdentity() {
  try {
    const raw = window.localStorage.getItem(SAVED_IDENTITY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function generateReservationPin() {
  const values = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(values);
    return String(1000 + (values[0] % 9000));
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function formatTime(value) {
  return new Date(value).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatDateLabel(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

function formatBoardDate(date) {
  return date.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}

function formatDurationUntil(targetMs, nowMs) {
  const diffMinutes = Math.max(0, Math.ceil((targetMs - nowMs) / 60000));
  if (diffMinutes < 60) return `${diffMinutes}분`;
  const hours = Math.floor(diffMinutes / 60);
  const minutes = diffMinutes % 60;
  return minutes > 0 ? `${hours}시간 ${minutes}분` : `${hours}시간`;
}

function formatDateTimeForApi(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}:00`,
  ].join("T");
}

function toAssetUrl(url) {
  return url ? `${STATIC_BASE}${url}` : null;
}

function reservationDisplayState(item, nowMs = Date.now()) {
  if (item.cancelled_at) return "cancelled";
  const startMs = new Date(item.start_at).getTime();
  const endMs = new Date(item.end_at).getTime();
  if (startMs <= nowMs && nowMs < endMs) return "current";
  if (startMs > nowMs) return "upcoming";
  return "past";
}

function sortRoomsForBoard(a, b, snapshots) {
  const order = { in_use: 0, available: 1, unknown: 2 };
  const statusA = snapshots[a.id]?.status || "unknown";
  const statusB = snapshots[b.id]?.status || "unknown";
  const gap = (order[statusA] ?? 99) - (order[statusB] ?? 99);
  return gap || a.name.localeCompare(b.name, "ko");
}

function userFriendlyError(message) {
  if (!message) return "요청을 처리하지 못했습니다.";
  if (message.includes("time slot conflict")) return "이미 예약된 시간입니다. 다른 시간을 선택해주세요.";
  if (message.includes("invalid pin")) return "PIN이 일치하지 않습니다.";
  if (message.includes("reservation not found")) return "예약을 찾을 수 없습니다.";
  if (message.includes("reservation already cancelled")) return "이미 취소된 예약입니다.";
  if (message.includes("room does not exist")) return "회의실을 찾을 수 없거나 비활성 상태입니다.";
  if (message.includes("Failed to fetch")) return "서버에 연결하지 못했습니다. 백엔드 실행 상태를 확인해주세요.";
  return message;
}

function buildInitialReservationForm() {
  const savedIdentity = readSavedReservationIdentity();
  const start = roundUpToNextSlot(new Date());
  const end = new Date(start);
  end.setHours(end.getHours() + 1);
  return {
    reserver_name: savedIdentity.reserver_name || "",
    team_name: savedIdentity.team_name || "",
    purpose: "",
    start_time: toLocalTimeValue(start),
    end_time: toLocalTimeValue(end),
    pin: "",
  };
}

function StatusPill({ state }) {
  const labels = {
    current: "진행 중",
    upcoming: "예정",
    past: "종료",
    free: "사용 가능",
    busy: "사용 중",
    unknown: "확인 중",
  };
  return <span className={`status-pill ${state}`}>{labels[state] || state}</span>;
}

export default function App() {
  const initialParams = new URLSearchParams(window.location.search);
  const initialTab = initialParams.get("tab");
  const initialRoom = initialParams.get("room") || "";
  const initialDate = initialParams.get("date") || todayDateString();

  const [tab, setTab] = useState(
    SUPPORTED_TABS.includes(initialTab) ? initialTab : "reservation"
  );
  const [tabletReturnTab, setTabletReturnTab] = useState("reservation");
  const [isRoomDrawerOpen, setIsRoomDrawerOpen] = useState(false);
  const [roomDrawerDragX, setRoomDrawerDragX] = useState(0);
  const [roomDrawerDragging, setRoomDrawerDragging] = useState(false);
  const roomDrawerDragRef = useRef({ active: false, moved: false, startOpen: false, startX: 0 });
  const [isBoardToolsOpen, setIsBoardToolsOpen] = useState(false);
  const boardToolsDragRef = useRef({ active: false, moved: false, startX: 0, startY: 0 });
  const [rooms, setRooms] = useState([]);
  const [selectedRoomId, setSelectedRoomId] = useState(initialRoom);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [reservations, setReservations] = useState([]);
  const [board, setBoard] = useState(null);
  const [boardSnapshots, setBoardSnapshots] = useState({});
  const [floorplans, setFloorplans] = useState([]);
  const [activeFloorplanId, setActiveFloorplanId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [serverStatus, setServerStatus] = useState("checking");
  const [roomSearch, setRoomSearch] = useState("");
  const [reservationSaving, setReservationSaving] = useState(false);
  const [recentReservation, setRecentReservation] = useState(null);
  const [suggestedSlot, setSuggestedSlot] = useState(null);
  const [cancelingReservationId, setCancelingReservationId] = useState("");
  const [cancelDialog, setCancelDialog] = useState({ reservation: null, pin: "" });
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [boardClock, setBoardClock] = useState(new Date());
  const [boardUpdatedAt, setBoardUpdatedAt] = useState(null);
  const [boardError, setBoardError] = useState("");
  const [highlightedReservationId, setHighlightedReservationId] = useState("");
  const [floorplanViewer, setFloorplanViewer] = useState(null);
  const [quickSlotAnchor, setQuickSlotAnchor] = useState(null);
  const [hasManualTimeChoice, setHasManualTimeChoice] = useState(false);
  const [reservationForm, setReservationForm] = useState(buildInitialReservationForm);
  const [rememberIdentity, setRememberIdentity] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(SAVED_IDENTITY_KEY));
    } catch {
      return false;
    }
  });

  const selectedRoom = useMemo(
    () => rooms.find((room) => String(room.id) === String(selectedRoomId)),
    [rooms, selectedRoomId]
  );

  async function refreshServerStatus() {
    try {
      await checkApiHealth();
      setServerStatus("online");
      return true;
    } catch {
      setServerStatus("offline");
      return false;
    }
  }

  const visibleRooms = useMemo(() => {
    const keyword = roomSearch.trim().toLowerCase();
    if (!keyword) return rooms;
    return rooms.filter((room) =>
      [room.name, room.location].some((value) => String(value || "").toLowerCase().includes(keyword))
    );
  }, [rooms, roomSearch]);

  const activeReservations = useMemo(
    () => reservations
      .filter((item) => !item.cancelled_at)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()),
    [reservations]
  );

  const currentReservation = useMemo(
    () => activeReservations.find((item) => reservationDisplayState(item) === "current") || null,
    [activeReservations]
  );

  const nextReservation = useMemo(
    () => activeReservations.find((item) => reservationDisplayState(item) === "upcoming") || null,
    [activeReservations]
  );

  const floorplanById = useMemo(
    () => new Map(floorplans.map((plan) => [String(plan.id), plan])),
    [floorplans]
  );

  const activeFloorplan = useMemo(
    () => floorplanById.get(String(activeFloorplanId)) || floorplans[0] || null,
    [activeFloorplanId, floorplanById, floorplans]
  );

  useEffect(() => {
    if (tab !== "reservation" || !highlightedReservationId) return;
    const target = document.querySelector(`[data-reservation-id="${highlightedReservationId}"]`);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [tab, highlightedReservationId, activeReservations]);

  async function loadRooms() {
    const data = await fetchRooms();
    setRooms(data);
    if (!selectedRoomId && data.length > 0) {
      setSelectedRoomId(String(data[0].id));
    }
  }

  async function loadReservations(roomId, date) {
    if (!roomId || !date) return;
    setReservations(await fetchReservations(roomId, date));
  }

  async function loadBoard(roomId, date) {
    if (!roomId || !date) return null;
    try {
      const data = await fetchRoomBoard(roomId, date);
      setBoard(data);
      setBoardError("");
      setBoardUpdatedAt(new Date());
      return data;
    } catch (err) {
      void refreshServerStatus();
      setBoardError(err.message || "회의실 보드 데이터를 불러오지 못했습니다.");
      throw err;
    }
  }

  useEffect(() => {
    (async () => {
      void refreshServerStatus();
      setLoading(true);
      setError("");
      try {
        await Promise.all([loadRooms(), loadFloorplans()]);
      } catch (err) {
        setError(userFriendlyError(err.message));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      void refreshServerStatus();
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedRoomId) return;
    (async () => {
      setLoading(true);
      setError("");
      try {
        if (tab === "reservation") await loadReservations(selectedRoomId, selectedDate);
        if (tab === "tablet") await loadBoard(selectedRoomId, selectedDate);
      } catch (err) {
        void refreshServerStatus();
        setError(userFriendlyError(err.message));
      } finally {
        setLoading(false);
      }
    })();
  }, [selectedRoomId, selectedDate, tab]);

  useEffect(() => {
    setHasManualTimeChoice(false);
    setQuickSlotAnchor(null);
    setSuggestedSlot(null);
  }, [selectedRoomId, selectedDate]);

  useEffect(() => {
    if (tab !== "reservation" || hasManualTimeChoice || !selectedRoomId || loading) return;

    const startMinutes = timeValueToMinutes(reservationForm.start_time);
    const endMinutes = timeValueToMinutes(reservationForm.end_time);
    const durationMinutes = Math.max(QUICK_SLOT_STEP_MINUTES, endMinutes - startMinutes || 60);
    const selectedEndDate = new Date(`${selectedDate}T00:00:00`);
    selectedEndDate.setMinutes(endMinutes, 0, 0);
    const needsAutoSlot =
      endMinutes <= startMinutes ||
      selectedEndDate <= new Date() ||
      isSlotRangeOccupied(startMinutes, endMinutes);

    if (!needsAutoSlot) return;

    const nextSlot = findNextAvailableSlot(durationMinutes);
    if (!nextSlot) return;

    setReservationForm((prev) => {
      if (prev.start_time === nextSlot.start && prev.end_time === nextSlot.end) return prev;
      return { ...prev, start_time: nextSlot.start, end_time: nextSlot.end };
    });
    setNotice(`${nextSlot.start} - ${nextSlot.end} 가능한 시간으로 자동 맞췄습니다.`);
  }, [tab, selectedRoomId, selectedDate, activeReservations, hasManualTimeChoice, loading, reservationForm.start_time, reservationForm.end_time]);

  useEffect(() => {
    if ((tab !== "board" && tab !== "tablet") || rooms.length === 0) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        rooms.map(async (room) => {
          try {
            return [room.id, await fetchRoomBoard(room.id, selectedDate)];
          } catch {
            return [room.id, null];
          }
        })
      );
      if (entries.some(([, snapshot]) => snapshot === null)) {
        void refreshServerStatus();
      }
      if (!cancelled) setBoardSnapshots(Object.fromEntries(entries));
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, rooms, selectedDate]);

  useEffect(() => {
    if (tab !== "tablet") return;
    const timer = setInterval(() => {
      loadBoard(selectedRoomId, selectedDate).catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
  }, [tab, selectedRoomId, selectedDate]);

  useEffect(() => {
    if (tab !== "board" && tab !== "tablet") return;
    setBoardClock(new Date());
    const timer = setInterval(() => setBoardClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, [tab]);

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!roomDrawerDragging) return undefined;
    const handlePointerMove = (event) => updateRoomDrawerDrag(event.clientX);
    const handlePointerUp = (event) => finishRoomDrawerDrag(event.clientX);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [roomDrawerDragging]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set("tab", tab);
    if (selectedRoomId) params.set("room", String(selectedRoomId));
    params.set("date", selectedDate);
    window.history.replaceState({}, "", `/?${params.toString()}`);
  }, [tab, selectedRoomId, selectedDate]);

  function updateReservationField(field, value) {
    if (field === "start_time" || field === "end_time") {
      setHasManualTimeChoice(true);
    }
    setQuickSlotAnchor(null);
    setSuggestedSlot(null);
    setReservationForm((prev) => ({ ...prev, [field]: value }));
  }

  function saveReservationIdentity(formValues) {
    try {
      if (!rememberIdentity) {
        window.localStorage.removeItem(SAVED_IDENTITY_KEY);
        return;
      }
      window.localStorage.setItem(
        SAVED_IDENTITY_KEY,
        JSON.stringify({
          reserver_name: formValues.reserver_name,
          team_name: formValues.team_name,
        })
      );
    } catch {
      // Saving identity is a convenience only; reservations must not depend on it.
    }
  }

  function selectPurposePreset(purpose) {
    setError("");
    setSuggestedSlot(null);
    setReservationForm((prev) => ({ ...prev, purpose }));
  }

  function findNextAvailableSlot(durationMinutes, afterMinutes = QUICK_SLOT_START_MINUTES) {
    const now = new Date();
    const isToday = selectedDate === dateStringFromDate(now);
    const roundedNow = roundUpToNextSlot(now);
    const todayStart = roundedNow.getHours() * 60 + roundedNow.getMinutes();
    const searchStart = Math.max(
      QUICK_SLOT_START_MINUTES,
      Math.ceil(afterMinutes / QUICK_SLOT_STEP_MINUTES) * QUICK_SLOT_STEP_MINUTES,
      isToday ? todayStart : QUICK_SLOT_START_MINUTES
    );

    for (
      let candidate = searchStart;
      candidate + durationMinutes <= QUICK_SLOT_END_MINUTES;
      candidate += QUICK_SLOT_STEP_MINUTES
    ) {
      if (!isSlotRangeOccupied(candidate, candidate + durationMinutes)) {
        return {
          start: minutesToTimeValue(candidate),
          end: minutesToTimeValue(candidate + durationMinutes),
          duration: durationMinutes,
        };
      }
    }

    return null;
  }

  function suggestNextAvailableSlot(durationMinutes, afterMinutes) {
    const nextSlot = findNextAvailableSlot(durationMinutes, afterMinutes);
    setSuggestedSlot(nextSlot);
    return nextSlot;
  }

  function applySuggestedSlot() {
    if (!suggestedSlot) return;
    setError("");
    setNotice(`${suggestedSlot.start} - ${suggestedSlot.end} 시간으로 변경했습니다.`);
    setHasManualTimeChoice(true);
    setQuickSlotAnchor(null);
    setReservationForm((prev) => ({
      ...prev,
      start_time: suggestedSlot.start,
      end_time: suggestedSlot.end,
    }));
    setSuggestedSlot(null);
  }

  function applyDuration(minutes) {
    setError("");
    setHasManualTimeChoice(true);
    const startMinutes = timeValueToMinutes(reservationForm.start_time);
    const endMinutes = startMinutes + minutes;
    if (endMinutes > QUICK_SLOT_END_MINUTES) {
      setError("선택한 시작 시간에서는 운영 종료 시간(22:00)을 넘습니다.");
      return;
    }
    if (isSlotRangeOccupied(startMinutes, endMinutes)) {
      const nextSlot = suggestNextAvailableSlot(minutes, startMinutes);
      setError(nextSlot ? "선택한 시간 범위에 이미 예약이 있습니다. 아래 추천 시간을 바로 적용할 수 있습니다." : "선택한 시간 범위에 이미 예약된 시간이 있습니다.");
      return;
    }
    setSuggestedSlot(null);
    setQuickSlotAnchor(null);
    setReservationForm((prev) => ({ ...prev, end_time: minutesToTimeValue(endMinutes) }));
  }

  function pickFirstAvailableSlot(durationMinutes = 60) {
    setError("");
    setNotice("");
    setHasManualTimeChoice(true);

    const now = new Date();
    const selectedDay = new Date(`${selectedDate}T00:00:00`);
    const isToday = selectedDate === dateStringFromDate(now);
    const roundedNow = roundUpToNextSlot(now);
    let startMinutes = isToday
      ? Math.max(QUICK_SLOT_START_MINUTES, roundedNow.getHours() * 60 + roundedNow.getMinutes())
      : QUICK_SLOT_START_MINUTES;

    if (!isToday && selectedDay < new Date(todayDateString())) {
      setSuggestedSlot(null);
      setError("지난 날짜는 예약할 수 없습니다.");
      return;
    }

    for (
      let candidate = startMinutes;
      candidate + durationMinutes <= QUICK_SLOT_END_MINUTES;
      candidate += QUICK_SLOT_STEP_MINUTES
    ) {
      if (!isSlotRangeOccupied(candidate, candidate + durationMinutes)) {
        setQuickSlotAnchor(null);
        setSuggestedSlot(null);
        setReservationForm((prev) => ({
          ...prev,
          start_time: minutesToTimeValue(candidate),
          end_time: minutesToTimeValue(candidate + durationMinutes),
        }));
        setNotice(`${minutesToTimeValue(candidate)}부터 ${durationMinutes}분 예약 시간을 선택했습니다.`);
        return;
      }
    }

    setSuggestedSlot(null);
    setError("선택일에 바로 잡을 수 있는 1시간 빈 시간이 없습니다. 다른 날짜나 시간을 선택해주세요.");
  }

  function isSlotRangeOccupied(startMinutes, endMinutes) {
    const slotStart = new Date(`${selectedDate}T00:00:00`);
    const slotEnd = new Date(`${selectedDate}T00:00:00`);
    slotStart.setMinutes(startMinutes, 0, 0);
    slotEnd.setMinutes(endMinutes, 0, 0);
    return activeReservations.some((reservation) => {
      const start = new Date(reservation.start_at);
      const end = new Date(reservation.end_at);
      return slotStart < end && slotEnd > start;
    });
  }

  function pickQuickSlot(slotStartMinutes) {
    setError("");
    setNotice("");
    setHasManualTimeChoice(true);

    const anchor = quickSlotAnchor ?? slotStartMinutes;
    const rangeStart = Math.min(anchor, slotStartMinutes);
    const rangeEnd = Math.max(anchor, slotStartMinutes) + QUICK_SLOT_STEP_MINUTES;

    if (isSlotRangeOccupied(rangeStart, rangeEnd)) {
      setQuickSlotAnchor(null);
      const nextSlot = suggestNextAvailableSlot(rangeEnd - rangeStart, rangeStart);
      setError(nextSlot ? "선택한 시간 범위에 이미 예약이 있습니다. 아래 추천 시간을 바로 적용할 수 있습니다." : "선택한 시간 범위에 이미 예약된 시간이 있습니다. 비어 있는 연속 구간을 선택해주세요.");
      return;
    }

    setSuggestedSlot(null);
    setReservationForm((prev) => ({
      ...prev,
      start_time: minutesToTimeValue(rangeStart),
      end_time: minutesToTimeValue(rangeEnd),
    }));
    setQuickSlotAnchor(quickSlotAnchor === null ? slotStartMinutes : null);
  }

  function isQuickSlotSelected(slotStartMinutes) {
    const startMinutes = timeValueToMinutes(reservationForm.start_time);
    const endMinutes = timeValueToMinutes(reservationForm.end_time);
    return slotStartMinutes >= startMinutes && slotStartMinutes + QUICK_SLOT_STEP_MINUTES <= endMinutes;
  }

  async function handleCreateReservation(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setRecentReservation(null);
    setSuggestedSlot(null);

    if (!selectedRoomId) {
      setError("회의실을 먼저 선택해주세요.");
      return;
    }

    try {
      const formData = new FormData(event.currentTarget);
      const rawPin = String(formData.get("pin") || reservationForm.pin).trim();
      const generatedPin = rawPin ? "" : generateReservationPin();
      const formValues = {
        reserver_name: String(formData.get("reserver_name") || reservationForm.reserver_name).trim(),
        team_name: String(formData.get("team_name") || reservationForm.team_name).trim(),
        purpose: String(formData.get("purpose") || reservationForm.purpose).trim(),
        start_time: String(formData.get("start_time") || reservationForm.start_time),
        end_time: String(formData.get("end_time") || reservationForm.end_time),
        pin: rawPin || generatedPin,
      };
      const [startHour, startMinute] = formValues.start_time.split(":").map(Number);
      const [endHour, endMinute] = formValues.end_time.split(":").map(Number);
      const startAt = new Date(`${selectedDate}T00:00:00`);
      const endAt = new Date(`${selectedDate}T00:00:00`);
      startAt.setHours(startHour, startMinute, 0, 0);
      endAt.setHours(endHour, endMinute, 0, 0);

      if (endAt <= startAt) {
        setSuggestedSlot(null);
        setError("종료 시간은 시작 시간보다 늦어야 합니다.");
        return;
      }
      if (endAt <= new Date()) {
        setSuggestedSlot(null);
        setError("지난 시간은 예약할 수 없습니다.");
        return;
      }

      const hasConflict = activeReservations.some((reservation) => {
        const reservedStart = new Date(reservation.start_at);
        const reservedEnd = new Date(reservation.end_at);
        return startAt < reservedEnd && endAt > reservedStart;
      });
      if (hasConflict) {
        const durationMinutes = Math.round((endAt.getTime() - startAt.getTime()) / 60000);
        const nextSlot = suggestNextAvailableSlot(durationMinutes, startHour * 60 + startMinute);
        setError(nextSlot ? "이미 예약된 시간입니다. 아래 추천 시간을 선택하면 바로 다시 예약할 수 있습니다." : "이미 예약된 시간입니다. 다른 시간을 선택해주세요.");
        return;
      }

      setReservationSaving(true);
      const createdReservation = await createReservation({
        room_id: Number(selectedRoomId),
        reserver_name: formValues.reserver_name,
        team_name: formValues.team_name,
        purpose: formValues.purpose,
        start_at: formatDateTimeForApi(startAt),
        end_at: formatDateTimeForApi(endAt),
        pin: formValues.pin,
      });
      saveReservationIdentity(formValues);
      await loadReservations(selectedRoomId, selectedDate);
      setHighlightedReservationId(String(createdReservation.id));
      setRecentReservation({
        ...createdReservation,
        room_name: selectedRoom?.name || "회의실",
        room_location: selectedRoom?.location || "",
        reservation_date: selectedDate,
        auto_cancel_pin: generatedPin || "",
      });
      setSuggestedSlot(null);
      setReservationForm((prev) => ({ ...prev, purpose: "", pin: "" }));
      setNotice("예약이 등록되었습니다.");
    } catch (err) {
      void refreshServerStatus();
      setError(userFriendlyError(err.message));
    } finally {
      setReservationSaving(false);
    }
  }

  function openCancelDialog(reservation) {
    setError("");
    setNotice("");
    setCancelDialog({ reservation, pin: "" });
  }

  function closeCancelDialog() {
    if (cancelingReservationId) return;
    setCancelDialog({ reservation: null, pin: "" });
  }

  async function handleCancelReservation(event) {
    event.preventDefault();
    const reservation = cancelDialog.reservation;
    const pin = cancelDialog.pin.trim();
    if (!reservation) return;
    if (!pin) {
      setError("예약 취소를 위해 PIN을 입력해주세요.");
      return;
    }

    setError("");
    setNotice("");
    setCancelingReservationId(reservation.id);
    try {
      await cancelReservation(reservation.id, pin);
      await loadReservations(selectedRoomId, selectedDate);
      setCancelDialog({ reservation: null, pin: "" });
      setNotice("예약이 취소되었습니다.");
    } catch (err) {
      void refreshServerStatus();
      setError(userFriendlyError(err.message));
    } finally {
      setCancelingReservationId("");
    }
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      setError("전체화면 전환에 실패했습니다. 브라우저에서 F11 키를 사용해주세요.");
    }
  }

  async function exitTabletMode() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      // Even if fullscreen exit fails, keep the user from getting trapped in kiosk mode.
    }
    handleTabChange(tabletReturnTab === "tablet" ? "reservation" : tabletReturnTab);
  }

  async function exitBoardToCalendar() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      // Calendar navigation should still work even if fullscreen exit is blocked.
    }
    handleTabChange("calendar");
  }

  function handleRoomDrawerPointerDown(event) {
    roomDrawerDragRef.current = {
      active: true,
      moved: false,
      startOpen: isRoomDrawerOpen,
      startX: event.clientX,
    };
    setRoomDrawerDragging(true);
    setRoomDrawerDragX(0);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function updateRoomDrawerDrag(clientX) {
    const drag = roomDrawerDragRef.current;
    if (!drag.active) return;
    const deltaX = clientX - drag.startX;
    if (Math.abs(deltaX) > 4) drag.moved = true;
    const nextOffset = drag.startOpen
      ? Math.max(-ROOM_DRAWER_WIDTH, Math.min(0, deltaX))
      : Math.max(0, Math.min(ROOM_DRAWER_WIDTH, deltaX));
    setRoomDrawerDragX(nextOffset);
  }

  function finishRoomDrawerDrag(clientX) {
    const drag = roomDrawerDragRef.current;
    if (!drag.active) return;
    const deltaX = clientX - drag.startX;
    const shouldOpen = drag.startOpen ? deltaX > -ROOM_DRAWER_TRIGGER : deltaX > ROOM_DRAWER_TRIGGER;
    setIsRoomDrawerOpen(shouldOpen);
    setRoomDrawerDragX(0);
    setRoomDrawerDragging(false);
    roomDrawerDragRef.current = { ...drag, active: false };
  }

  function handleRoomDrawerPointerMove(event) {
    updateRoomDrawerDrag(event.clientX);
  }

  function handleRoomDrawerPointerUp(event) {
    finishRoomDrawerDrag(event.clientX);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  function handleRoomDrawerToggle() {
    if (roomDrawerDragRef.current.moved) {
      roomDrawerDragRef.current = { ...roomDrawerDragRef.current, moved: false };
      return;
    }
    setIsRoomDrawerOpen((open) => !open);
  }

  function handleBoardToolsPointerDown(event) {
    boardToolsDragRef.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      startY: event.clientY,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handleBoardToolsPointerMove(event) {
    const drag = boardToolsDragRef.current;
    if (!drag.active) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (Math.abs(deltaX) > 8 || Math.abs(deltaY) > 8) {
      drag.moved = true;
      setIsBoardToolsOpen(true);
    }
  }

  function startAnotherReservation() {
    setRecentReservation(null);
    setSuggestedSlot(null);
    setNotice("");
    setError("");
  }

  function handleBoardToolsPointerUp(event) {
    boardToolsDragRef.current = { ...boardToolsDragRef.current, active: false };
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  function handleBoardToolsToggle() {
    if (boardToolsDragRef.current.moved) {
      boardToolsDragRef.current = { ...boardToolsDragRef.current, moved: false };
      return;
    }
    setIsBoardToolsOpen((open) => !open);
  }

  function handleTabChange(nextTab) {
    setNotice("");
    setError("");
    setIsBoardToolsOpen(false);
    if (nextTab === "tablet" && tab !== "tablet") {
      setTabletReturnTab(tab || "reservation");
    }
    setTab(nextTab);
  }

  function openTabletBoard(roomId = selectedRoomId) {
    const nextRoomId = roomId || rooms[0]?.id;
    if (nextRoomId) setSelectedRoomId(String(nextRoomId));
    setTabletReturnTab("board");
    setTab("tablet");
  }

  async function loadFloorplans() {
    try {
      const data = await fetchFloorplans(SPACE_ID);
      setFloorplans(data.items || []);
      setActiveFloorplanId(data.active_id || data.items?.[0]?.id || "");
    } catch {
      setFloorplans([]);
      setActiveFloorplanId("");
    }
  }

  function openReservationFromCalendar(reservation) {
    const start = new Date(reservation.start_at);
    const end = new Date(reservation.end_at);
    setSelectedRoomId(String(reservation.room_id));
    setSelectedDate(dateStringFromDate(start));
    setHighlightedReservationId(String(reservation.id));
    setReservationForm((prev) => ({
      ...prev,
      start_time: toLocalTimeValue(start),
      end_time: toLocalTimeValue(end),
    }));
    handleTabChange("reservation");
  }

  const isBoardLike = tab === "board" || tab === "tablet";
  const isTabletMode = tab === "tablet";
  const isSoftBluePage = tab === "reservation" || tab === "calendar" || tab === "board" || tab === "tablet";

  function renderAlerts() {
    return (
      <div className="app-alert-stack" aria-live="polite">
        {notice ? <p className="notice">{notice}</p> : null}
        {error ? <p className="error">{error}</p> : null}
      </div>
    );
  }

  function renderServerStatusBanner() {
    if (serverStatus !== "offline") return null;
    return (
      <div className="server-status-banner" role="status" aria-live="assertive">
        <strong>서버 연결이 끊겼습니다.</strong>
        <span>표시 중인 예약/도면 정보가 최신이 아닐 수 있습니다.</span>
        <button type="button" onClick={() => { void refreshServerStatus(); }}>
          재확인
        </button>
      </div>
    );
  }

  function renderReservationPage() {
    const nowMs = Date.now();
    const selectedDateLabel = formatDateLabel(selectedDate);
    const selectedStartMinutes = timeValueToMinutes(reservationForm.start_time);
    const selectedEndMinutes = timeValueToMinutes(reservationForm.end_time);
    const selectedDurationMinutes = Math.max(0, selectedEndMinutes - selectedStartMinutes);
    const selectedTimeSummary = `${reservationForm.start_time} - ${reservationForm.end_time}`;
    const selectedDurationSummary = selectedDurationMinutes >= 60 && selectedDurationMinutes % 60 === 0
      ? `${selectedDurationMinutes / 60}시간`
      : `${selectedDurationMinutes}분`;
    const selectedEndDate = new Date(`${selectedDate}T00:00:00`);
    selectedEndDate.setMinutes(selectedEndMinutes, 0, 0);
    const selectedRangeIsValid = selectedEndMinutes > selectedStartMinutes;
    const selectedRangeIsPast = selectedRangeIsValid && selectedEndDate <= new Date();
    const selectedRangeHasConflict = selectedRangeIsValid && isSlotRangeOccupied(selectedStartMinutes, selectedEndMinutes);
    const missingFieldCount = [
      !selectedRoom,
      !selectedRangeIsValid || selectedRangeIsPast || selectedRangeHasConflict,
      reservationForm.reserver_name.trim().length === 0,
      reservationForm.team_name.trim().length === 0,
      reservationForm.purpose.trim().length === 0,
    ].filter(Boolean).length;
    const isReservationReady = missingFieldCount === 0 && serverStatus !== "offline";
    const formHintMessage = serverStatus === "offline"
      ? "서버 연결을 먼저 확인해주세요."
      : selectedRangeHasConflict
        ? "선택한 시간에 이미 예약이 있습니다."
        : selectedRangeIsPast
          ? "지난 시간은 예약할 수 없습니다."
          : !selectedRangeIsValid
            ? "시작/종료 시간을 다시 확인해주세요."
            : "필수 정보만 입력하면 바로 예약됩니다.";
    const bookingSubmitLabel = reservationSaving
      ? "예약 중"
      : serverStatus === "offline"
        ? "서버 확인 필요"
        : isReservationReady
          ? "예약 등록"
          : `입력 ${missingFieldCount}개 남음`;
    const selectedRoomFloorplan = selectedRoom?.floorplan_id
      ? floorplanById.get(String(selectedRoom.floorplan_id))
      : activeFloorplan;
    const selectedRoomFloorplanUrl = selectedRoom ? toAssetUrl(selectedRoomFloorplan?.url) : "";
    const selectedRoomFloorplanName = selectedRoom?.floorplan_name || selectedRoomFloorplan?.name || "위치 정보 미지정";
    const selectedRoomFloorplanLabel = selectedRoom?.floorplan_id
      ? selectedRoomFloorplanName
      : selectedRoomFloorplan
        ? `${selectedRoomFloorplanName} · 기본`
        : selectedRoomFloorplanName;

    return (
      <section className="public-page reservation-page-v2">
        <section className="reservation-start-panel" aria-label="예약 시작">
          <div className="reservation-start-head">
            <div>
              <p className="eyebrow">Quick Booking</p>
              <h2>회의실과 날짜 선택</h2>
              <span>회의실을 고르고 바로 아래에서 시간을 선택하세요.</span>
            </div>
            <div className="date-stepper" aria-label="예약 날짜 선택">
              <button type="button" onClick={() => setSelectedDate((prev) => addDaysToDateString(prev, -1))}>이전</button>
              <input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} />
              <button type="button" onClick={() => setSelectedDate((prev) => addDaysToDateString(prev, 1))}>다음</button>
              <button type="button" className="today-button" onClick={() => setSelectedDate(todayDateString())}>오늘</button>
            </div>
          </div>
          <div className="reservation-room-toolbar">
            <strong>회의실 선택</strong>
            <input
              type="search"
              className="room-search-input"
              placeholder="회의실명 또는 위치 검색"
              value={roomSearch}
              onChange={(event) => setRoomSearch(event.target.value)}
            />
          </div>
          <div className="room-card-grid compact-room-grid">
            {visibleRooms.map((room) => {
              const isSelected = String(room.id) === String(selectedRoomId);
              return (
                <button
                  key={room.id}
                  type="button"
                  className={`room-choice-card ${isSelected ? "selected" : ""}`}
                  onClick={() => setSelectedRoomId(String(room.id))}
                >
                  <span className="room-choice-name">{room.name}</span>
                  <span>{room.location}</span>
                  <small>{room.capacity}명 수용</small>
                </button>
              );
            })}
          </div>
        </section>

        <section className="reservation-layout-v2">
          <article className="panel reservation-timeline-panel">
            <div className="selected-room-summary">
              <div className="selected-room-copy">
                <p className="eyebrow">Step 2</p>
                <h3>{selectedRoom?.name || "회의실"}</h3>
                <p>{selectedRoom ? `${selectedRoom.location} · ${selectedRoom.capacity}명 · ${selectedDateLabel}` : "회의실을 선택해주세요."}</p>
              </div>
              {selectedRoom ? (
                <button
                  type="button"
                  className={`reservation-location-mini ${selectedRoomFloorplanUrl ? "has-image" : "is-empty"}`}
                  onClick={() => selectedRoomFloorplanUrl && setFloorplanViewer({
                    url: selectedRoomFloorplanUrl,
                    roomName: selectedRoom.name,
                    name: selectedRoomFloorplanLabel,
                  })}
                  disabled={!selectedRoomFloorplanUrl}
                  aria-label={`${selectedRoom.name} 회의실 위치보기`}
                >
                  <strong>회의실 위치보기</strong>
                  <small>{selectedRoomFloorplanUrl ? "도면 팝업 열기" : "위치 이미지 없음"}</small>
                </button>
              ) : null}
              <div className={`availability-card ${currentReservation ? "busy" : "free"}`}>
                <strong>{currentReservation ? currentReservation.purpose : "바로 예약 가능"}</strong>
                <small>{nextReservation ? `다음 ${formatTime(nextReservation.start_at)} · ${nextReservation.purpose}` : "다음 예약 없음"}</small>
              </div>
            </div>
            <div className="slot-section-head">
              <div>
                <h4>빠른 시간 선택</h4>
                <span>처음 누른 시간이 시작, 다음 누른 시간이 종료입니다. 30분 단위로 선택합니다.</span>
              </div>
              <button type="button" className="quick-pick-button" onClick={() => pickFirstAvailableSlot(60)}>
                가장 빠른 1시간
              </button>
            </div>
            <div className="reservation-slot-grid clean-slots">
              {QUICK_TIME_SLOTS.map((slotStartMinutes) => {
                const occupied = isSlotRangeOccupied(slotStartMinutes, slotStartMinutes + QUICK_SLOT_STEP_MINUTES);
                const selected = isQuickSlotSelected(slotStartMinutes);
                const isAnchor = quickSlotAnchor === slotStartMinutes;
                const label = minutesToTimeValue(slotStartMinutes);
                const endLabel = minutesToTimeValue(slotStartMinutes + QUICK_SLOT_STEP_MINUTES);
                return (
                  <button
                    key={slotStartMinutes}
                    type="button"
                    className={`reservation-slot ${occupied ? "occupied" : "open"} ${selected ? "selected" : ""} ${isAnchor ? "range-anchor" : ""}`}
                    onClick={() => !occupied && pickQuickSlot(slotStartMinutes)}
                    disabled={occupied}
                  >
                    <span>{label}</span>
                    <strong>{occupied ? "예약됨" : isAnchor ? "시작" : selected ? "선택됨" : endLabel}</strong>
                  </button>
                );
              })}
            </div>

            <div className="agenda-panel">
              <div className="section-title-row compact">
                <div>
                  <p className="eyebrow">Schedule</p>
                  <h3>선택일 예약</h3>
                </div>
                <span className="count-badge">{loading ? "불러오는 중" : `${activeReservations.length}건`}</span>
              </div>
              {activeReservations.length === 0 && !loading ? (
                <p className="reservation-empty">예약이 없습니다. 위 시간대를 눌러 빠르게 시간을 선택하세요.</p>
              ) : (
                <ul className="reservation-agenda-list-v2">
                  {activeReservations.map((item) => {
                    const state = reservationDisplayState(item, nowMs);
                    return (
                      <li
                        key={item.id}
                        className={`agenda-row ${state} ${String(item.id) === highlightedReservationId ? "is-highlighted" : ""}`}
                        data-reservation-id={item.id}
                      >
                        <div className="agenda-time">
                          <strong>{formatTime(item.start_at)}</strong>
                          <span>{formatTime(item.end_at)}</span>
                        </div>
                        <div className="agenda-main">
                          <strong>{item.purpose}</strong>
                          <span>{item.reserver_name} · {item.team_name}</span>
                        </div>
                        <StatusPill state={state} />
                        <button
                          type="button"
                          className="ghost-danger"
                          onClick={() => openCancelDialog(item)}
                          disabled={cancelingReservationId === item.id}
                        >
                          {cancelingReservationId === item.id ? "취소 중" : "취소"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </article>

          <article className="panel reservation-form-panel-v2">
            <p className="eyebrow">Step 3</p>
            <h3>예약 정보 입력</h3>
            <div className="reservation-summary-strip" aria-live="polite">
              <span>예약 요약</span>
              <strong>{selectedRoom ? `${selectedRoom.name} · ${selectedDateLabel}` : "회의실을 먼저 선택해주세요."}</strong>
              <small>{selectedDurationMinutes > 0 ? `${selectedTimeSummary} · ${selectedDurationSummary}` : "시간을 선택해주세요."}</small>
            </div>
            {suggestedSlot ? (
              <section className="reservation-suggestion-card" role="status" aria-live="polite">
                <div>
                  <span>추천 시간</span>
                  <strong>{suggestedSlot.start} - {suggestedSlot.end}</strong>
                  <p>같은 길이로 바로 예약 가능한 다음 시간입니다.</p>
                </div>
                <button type="button" onClick={applySuggestedSlot}>
                  추천 시간 적용
                </button>
              </section>
            ) : null}
            {recentReservation ? (
              <section className="reservation-success-card" role="status" aria-live="polite">
                <div>
                  <span>예약 완료</span>
                  <strong>{recentReservation.room_name} · {formatTime(recentReservation.start_at)} - {formatTime(recentReservation.end_at)}</strong>
                  <p>{formatDateLabel(recentReservation.reservation_date)} · {recentReservation.purpose}</p>
                  <small>{recentReservation.team_name} · {recentReservation.reserver_name}</small>
                  {recentReservation.auto_cancel_pin ? (
                    <div className="reservation-auto-pin">
                      <span>자동 취소 PIN</span>
                      <strong>{recentReservation.auto_cancel_pin}</strong>
                      <small>예약을 취소할 때 이 번호를 입력하세요.</small>
                    </div>
                  ) : (
                    <small>예약 취소는 입력한 PIN으로 가능합니다.</small>
                  )}
                </div>
                <div className="reservation-success-actions">
                  <button type="button" onClick={() => openTabletBoard(recentReservation.room_id)}>
                    회의실 보드 보기
                  </button>
                  <button type="button" onClick={startAnotherReservation}>
                    새 예약 입력
                  </button>
                </div>
              </section>
            ) : null}
            <form className="booking-form" onSubmit={handleCreateReservation}>
              <label>
                예약자
                <input name="reserver_name" value={reservationForm.reserver_name} onChange={(event) => updateReservationField("reserver_name", event.target.value)} placeholder="이름" required />
              </label>
              <label>
                팀명
                <input name="team_name" value={reservationForm.team_name} onChange={(event) => updateReservationField("team_name", event.target.value)} placeholder="소속 팀" required />
              </label>
              <label className="full-field">
                목적
                <input name="purpose" value={reservationForm.purpose} onChange={(event) => updateReservationField("purpose", event.target.value)} placeholder="예: 주간 회의, 면접, 고객 미팅" required />
              </label>
              <div className="preset-chip-row full-field" aria-label="목적 빠른 선택">
                {PURPOSE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={reservationForm.purpose === preset ? "active" : ""}
                    onClick={() => selectPurposePreset(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div className="time-pair">
                <label>
                  시작
                  <input name="start_time" type="time" value={reservationForm.start_time} onChange={(event) => updateReservationField("start_time", event.target.value)} onInput={(event) => updateReservationField("start_time", event.currentTarget.value)} required />
                </label>
                <label>
                  종료
                  <input name="end_time" type="time" value={reservationForm.end_time} onChange={(event) => updateReservationField("end_time", event.target.value)} onInput={(event) => updateReservationField("end_time", event.currentTarget.value)} required />
                </label>
              </div>
              <div className="duration-chip-row full-field" aria-label="예약 길이 빠른 선택">
                {DURATION_PRESETS.map((preset) => (
                  <button
                    key={preset.minutes}
                    type="button"
                    className={selectedDurationMinutes === preset.minutes ? "active" : ""}
                    onClick={() => applyDuration(preset.minutes)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <label className="full-field">
                취소 PIN <span className="optional-label">선택사항</span>
                <input name="pin" type="password" minLength={4} maxLength={10} value={reservationForm.pin} onChange={(event) => updateReservationField("pin", event.target.value)} placeholder="비워두면 4자리 PIN을 자동 생성합니다." />
              </label>
              <label className="remember-identity full-field">
                <input
                  type="checkbox"
                  checked={rememberIdentity}
                  onChange={(event) => setRememberIdentity(event.target.checked)}
                />
                <span>이름과 팀명을 이 브라우저에 저장</span>
              </label>
              <button type="submit" className="submit booking-submit" disabled={reservationSaving || !isReservationReady}>
                {bookingSubmitLabel}
              </button>
              {!isReservationReady ? <p className="reservation-form-hint">{formHintMessage}</p> : null}
            </form>
          </article>
        </section>
      </section>
    );
  }

  function renderCalendarPage() {
    return (
      <section className="public-page calendar-page-v2">
        <CalendarView rooms={rooms} onOpenReservation={openReservationFromCalendar} />
      </section>
    );
  }

  function renderBoardWall() {
    const sortedRooms = [...rooms].sort((a, b) => sortRoomsForBoard(a, b, boardSnapshots));
    const nowMs = boardClock.getTime();
    const isToday = selectedDate === dateStringFromDate(boardClock);
    return (
      <section className="board-wrap board-wall-wrap clean-board-wall">
        <div className={`board-wall-toolbar board-control-drawer ${isBoardToolsOpen ? "is-open" : ""}`} aria-label="회의실 현황 조작">
          <div className="board-wall-title">
            <p>Room Status</p>
            <h2>회의실 현황</h2>
          </div>
          <button
            type="button"
            className="board-control-handle"
            aria-expanded={isBoardToolsOpen}
            onClick={handleBoardToolsToggle}
            onPointerDown={handleBoardToolsPointerDown}
            onPointerMove={handleBoardToolsPointerMove}
            onPointerUp={handleBoardToolsPointerUp}
            onPointerCancel={handleBoardToolsPointerUp}
          >
            조작
          </button>
          <div className="board-wall-tools board-control-panel">
            <span className="board-wall-date">{formatBoardDate(boardClock)}</span>
            <span className="board-wall-clock">
              {boardClock.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}
            </span>
            <div className="board-mode-switch" role="radiogroup" aria-label="회의실 화면 선택">
              <button type="button" className="active" role="radio" aria-checked="true">
                회의실 현황
              </button>
              <button type="button" role="radio" aria-checked="false" onClick={() => openTabletBoard()} disabled={sortedRooms.length === 0}>
                회의실 보드
              </button>
            </div>
            <button type="button" className="board-calendar-exit" onClick={exitBoardToCalendar}>
              나가기
            </button>
            <button type="button" className="board-fullscreen-button" onClick={toggleFullscreen}>
              {isFullscreen ? "전체화면 나가기" : "전체화면 들어가기"}
            </button>
          </div>
        </div>

        <div className="board-wall-grid">
          {sortedRooms.map((room) => {
            const snapshot = boardSnapshots[room.id];
            const status = snapshot?.status || "unknown";
            const current = snapshot?.now_reservation;
            const next = snapshot?.next_reservation;
            const reservations = snapshot?.today_reservations ?? [];
            const count = reservations.length;
            const remainingCount = isToday
              ? reservations.filter((reservation) => new Date(reservation.end_at).getTime() >= nowMs).length
              : count;
            const floorplan = room.floorplan_id ? floorplanById.get(String(room.floorplan_id)) : activeFloorplan;
            const floorplanUrl = toAssetUrl(floorplan?.url);
            const floorplanName = room.floorplan_name || floorplan?.name || "위치 정보 미지정";
            const floorplanLabel = room.floorplan_id ? floorplanName : floorplan ? `${floorplanName} · 기본` : floorplanName;
            const currentEndMs = current ? new Date(current.end_at).getTime() : null;
            const nextStartMs = next ? new Date(next.start_at).getTime() : null;
            const availabilityLabel = current ? "사용 중" : "사용 가능";
            const availabilityDetail = current
              ? `${formatTime(current.end_at)} 종료 · ${current.purpose}`
              : next
                ? `${formatTime(next.start_at)}까지 사용 가능`
                : "남은 예약 없이 비어 있습니다.";
            const countdownText = current && currentEndMs
              ? `${formatDurationUntil(currentEndMs, nowMs)} 후 종료`
              : next && nextStartMs
                ? `${formatDurationUntil(nextStartMs, nowMs)} 후 다음 예약`
                : isToday
                  ? "오늘 예약 없음"
                  : selectedDate;
            return (
              <article key={room.id} className={`board-wall-card ${status}`}>
                <div className="board-wall-card-head">
                  <div>
                    <h3>{room.name}</h3>
                    <p>{room.location} · {room.capacity}명</p>
                  </div>
                  <StatusPill state={status === "in_use" ? "busy" : status === "available" ? "free" : "unknown"} />
                </div>
                <button
                  type="button"
                  className={`board-wall-floorplan-trigger ${floorplanUrl ? "has-image" : "is-empty"}`}
                  onClick={() => floorplanUrl && setFloorplanViewer({ url: floorplanUrl, roomName: room.name, name: floorplanLabel })}
                  disabled={!floorplanUrl}
                >
                  <span>위치</span>
                  <strong>{floorplanUrl ? "회의실 위치 보기" : "위치 정보 없음"}</strong>
                  <small>{floorplanLabel}</small>
                </button>
                <section className={`board-wall-door-summary ${current ? "busy" : "free"}`}>
                  <div className="board-wall-door-now">
                    <span>현재</span>
                    <strong>{availabilityLabel}</strong>
                    <p>{availabilityDetail}</p>
                  </div>
                  <div className="board-wall-door-next">
                    <span>다음 예약</span>
                    <strong>{next ? formatTime(next.start_at) : "예정 없음"}</strong>
                    <p>{next ? next.purpose : "바로 사용할 수 있습니다."}</p>
                  </div>
                  <div className="board-wall-door-count">
                    <span>{isToday ? "오늘 남은 예약" : "선택일 예약"}</span>
                    <strong>{remainingCount}건</strong>
                    <p>{countdownText}</p>
                  </div>
                </section>
                <div className="board-wall-card-foot">
                  <span>전체 예약 {count}건</span>
                  <button
                    type="button"
                    onClick={() => openTabletBoard(room.id)}
                  >
                    회의실 보드
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  function renderTabletBoard() {
    const allReservations = board?.today_reservations ?? [];
    const currentBoardReservation = board?.now_reservation ?? null;
    const nextBoardReservation = board?.next_reservation ?? null;
    const nowMs = boardClock.getTime();
    const barStart = 8;
    const barEnd = 22;
    const barSpan = barEnd - barStart;
    const nowHour = boardClock.getHours() + boardClock.getMinutes() / 60;
    const nowPercent = Math.min(100, Math.max(0, ((nowHour - barStart) / barSpan) * 100));
    const isToday = selectedDate === dateStringFromDate(boardClock);
    const tabletWidth = selectedRoom?.tablet_width ?? 1280;
    const tabletHeight = selectedRoom?.tablet_height ?? 800;
    const tabletRatio = tabletWidth / tabletHeight;
    const selectedBoardDate = new Date(`${selectedDate}T00:00:00`);
    const boardUpdatedText = boardUpdatedAt
      ? boardUpdatedAt.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
      : null;
    const hasBoardData = Boolean(board);
    const isBoardStale = Boolean(boardError) || serverStatus === "offline";
    const boardFreshnessState = isBoardStale ? "stale" : hasBoardData ? "fresh" : "pending";
    const boardFreshnessLabel = isBoardStale ? "정보 확인 필요" : hasBoardData ? "최신 정보" : "동기화 대기";
    const boardFreshnessDetail = isBoardStale
      ? boardUpdatedText
        ? `마지막 성공 갱신 ${boardUpdatedText}. 서버 연결 후 자동 갱신됩니다.`
        : "아직 회의실 정보를 불러오지 못했습니다. 서버 연결을 확인해주세요."
      : boardUpdatedText
        ? `${boardUpdatedText} 기준으로 표시 중입니다.`
        : "회의실 정보를 불러오는 중입니다.";
    const remainingReservations = allReservations.filter((reservation) => new Date(reservation.end_at).getTime() >= nowMs);
    const currentEndMs = currentBoardReservation ? new Date(currentBoardReservation.end_at).getTime() : null;
    const nextStartMs = nextBoardReservation ? new Date(nextBoardReservation.start_at).getTime() : null;
    const doorStatusLabel = !hasBoardData || isBoardStale ? "확인 필요" : currentBoardReservation ? "사용 중" : "사용 가능";
    const doorStatusDetail = !hasBoardData
      ? "회의실 정보를 불러오는 중입니다."
      : isBoardStale
        ? "서버 연결 또는 갱신 상태를 확인해주세요."
        : currentBoardReservation
          ? `${formatTime(currentBoardReservation.end_at)} 종료 · ${currentBoardReservation.purpose}`
          : nextBoardReservation
            ? `${formatTime(nextBoardReservation.start_at)}까지 사용 가능`
            : "오늘 남은 예약이 없습니다.";
    const doorStatusCountdown = !hasBoardData || isBoardStale
      ? "최신 정보 확인 필요"
      : currentBoardReservation && currentEndMs
      ? `${formatDurationUntil(currentEndMs, nowMs)} 후 종료`
      : nextBoardReservation && nextStartMs
        ? `${formatDurationUntil(nextStartMs, nowMs)} 후 다음 예약`
        : isToday
          ? "오늘 예약 없음"
          : "선택일 기준";

    return (
      <section className="board-wrap tablet-wrap clean-tablet-wrap">
        <div className={`tablet-toolbar board-control-drawer ${isBoardToolsOpen ? "is-open" : ""}`}>
          <button
            type="button"
            className="board-control-handle"
            aria-expanded={isBoardToolsOpen}
            onClick={handleBoardToolsToggle}
            onPointerDown={handleBoardToolsPointerDown}
            onPointerMove={handleBoardToolsPointerMove}
            onPointerUp={handleBoardToolsPointerUp}
            onPointerCancel={handleBoardToolsPointerUp}
          >
            조작
          </button>
          <div className="board-wall-tools tablet-board-tools board-control-panel">
            <span className="board-wall-date">{formatBoardDate(selectedBoardDate)}</span>
            <span className="board-wall-clock">
              {boardClock.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}
            </span>
            <div className="board-mode-switch tablet-mode-switch" role="radiogroup" aria-label="회의실 화면 선택">
              <button type="button" role="radio" aria-checked="false" onClick={exitTabletMode}>
                회의실 현황
              </button>
              <button type="button" className="active" role="radio" aria-checked="true">
                회의실 보드
              </button>
            </div>
            <button type="button" className="board-calendar-exit" onClick={exitBoardToCalendar}>
              나가기
            </button>
            <button type="button" className="board-fullscreen-button" onClick={toggleFullscreen}>
              {isFullscreen ? "전체화면 나가기" : "전체화면 들어가기"}
            </button>
          </div>
        </div>

        <div className="tablet-stage-shell">
          <div className="tablet-stage" style={{ "--tablet-ratio": tabletRatio, aspectRatio: `${tabletWidth} / ${tabletHeight}` }}>
            <div className="board-layout board-layout-tablet">
              <aside
                className={`board-room-list tablet-room-drawer ${isRoomDrawerOpen ? "is-open" : ""} ${roomDrawerDragging ? "is-dragging" : ""}`}
                style={{ "--drawer-offset": `${roomDrawerDragX}px` }}
              >
                <button
                  type="button"
                  className="room-drawer-handle"
                  aria-expanded={isRoomDrawerOpen}
                  onClick={handleRoomDrawerToggle}
                  onPointerDown={handleRoomDrawerPointerDown}
                  onPointerMove={handleRoomDrawerPointerMove}
                  onPointerUp={handleRoomDrawerPointerUp}
                  onPointerCancel={handleRoomDrawerPointerUp}
                >
                  <span>전체 회의실</span>
                  <strong>{isRoomDrawerOpen ? "닫기" : "열기"}</strong>
                </button>
                <h3>전체 회의실</h3>
                <ul>
                  {rooms.map((room) => {
                    const status = boardSnapshots[room.id]?.status || "unknown";
                    return (
                      <li key={room.id}>
                        <button
                          type="button"
                          className={String(selectedRoomId) === String(room.id) ? "room-selected" : ""}
                          onClick={() => {
                            setSelectedRoomId(String(room.id));
                            setIsRoomDrawerOpen(false);
                          }}
                        >
                          <span>{room.name}</span>
                          <span className={`room-state ${status === "in_use" ? "busy" : status === "available" ? "free" : "unknown"}`}>
                            {status === "in_use" ? "사용중" : status === "available" ? "가능" : "-"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </aside>

              <article className="board-v2">
                <div className="board-v2-header">
                  <div className="board-v2-title">
                    <h2 className="board-v2-room">{board?.room_name || selectedRoom?.name || "회의실"}</h2>
                    <p className="board-v2-date">{formatBoardDate(selectedBoardDate)}</p>
                  </div>
                  <div className="board-v2-right">
                    <span className="board-v2-clock">
                      {boardClock.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}
                    </span>
                    {board ? <StatusPill state={board.status === "in_use" ? "busy" : "free"} /> : null}
                    <span className={`board-v2-sync ${boardError ? "error" : ""}`}>
                      {boardError ? "갱신 실패" : boardUpdatedText ? `${boardUpdatedText} 갱신` : "동기화 대기"}
                    </span>
                  </div>
                </div>

                <section className={`board-v2-freshness-strip ${boardFreshnessState}`} role="status" aria-live="polite">
                  <span>{boardFreshnessLabel}</span>
                  <strong>{boardFreshnessDetail}</strong>
                </section>

                <section className={`board-v2-glance-rail ${currentBoardReservation ? "busy" : "free"} ${isBoardStale || !hasBoardData ? "stale" : ""}`} aria-label="회의실 보드 핵심 요약">
                  <div className="primary">
                    <span>지금</span>
                    <strong>{doorStatusLabel}</strong>
                    <small>{doorStatusCountdown}</small>
                  </div>
                  <div>
                    <span>다음</span>
                    <strong>{nextBoardReservation ? formatTime(nextBoardReservation.start_at) : "예정 없음"}</strong>
                    <small>{nextBoardReservation ? nextBoardReservation.purpose : "다음 예약 없음"}</small>
                  </div>
                  <div>
                    <span>남은 예약</span>
                    <strong>{isToday ? remainingReservations.length : allReservations.length}건</strong>
                    <small>{isToday ? "오늘 기준" : selectedDate}</small>
                  </div>
                </section>

                <div className="board-v2-bar-wrap">
                  <div className="board-v2-bar">
                    {Array.from({ length: barSpan + 1 }, (_, index) => barStart + index).map((hour) => (
                      <div key={hour} className="board-v2-tick" style={{ left: `${((hour - barStart) / barSpan) * 100}%` }}>
                        <span>{String(hour).padStart(2, "0")}</span>
                      </div>
                    ))}
                    {allReservations.map((reservation) => {
                      const start = new Date(reservation.start_at);
                      const end = new Date(reservation.end_at);
                      const startHour = start.getHours() + start.getMinutes() / 60;
                      const endHour = end.getHours() + end.getMinutes() / 60;
                      const left = Math.max(0, ((startHour - barStart) / barSpan) * 100);
                      const width = Math.min(100 - left, ((endHour - startHour) / barSpan) * 100);
                      const state = end.getTime() < nowMs ? "past" : start.getTime() <= nowMs ? "current" : "upcoming";
                      return (
                        <div
                          key={reservation.id}
                          className={`board-v2-block ${state}`}
                          style={{ left: `${left}%`, width: `${Math.max(width, 0.5)}%` }}
                          title={`${reservation.purpose} (${formatTime(reservation.start_at)}-${formatTime(reservation.end_at)})`}
                        />
                      );
                    })}
                    {isToday && nowHour >= barStart && nowHour <= barEnd ? <div className="board-v2-needle" style={{ left: `${nowPercent}%` }} /> : null}
                  </div>
                </div>

                {board ? (
                  <ul className="board-v2-agenda">
                    {allReservations.length === 0 ? <li className="board-v2-empty">선택일 일정이 없습니다.</li> : null}
                    {allReservations.map((reservation) => {
                      const state = reservationDisplayState(reservation, nowMs);
                      return (
                        <li key={reservation.id} className={`board-v2-item ${state}`}>
                          <div className="board-v2-item-time">{formatTime(reservation.start_at)}<br />{formatTime(reservation.end_at)}</div>
                          <div className="board-v2-item-body">
                            <span className="board-v2-purpose">{reservation.purpose}</span>
                            <span className="board-v2-meta">{reservation.team_name} · {reservation.reserver_name}</span>
                          </div>
                          {state === "current" ? <span className="board-v2-now-badge">진행 중</span> : null}
                          {state === "upcoming" && board.next_reservation?.id === reservation.id ? <span className="board-v2-next-badge">다음</span> : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="board-v2-loading">회의실 보드 데이터를 불러오는 중입니다.</p>
                )}
              </article>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <main className={`intranet-app user-app-v2 ${isSoftBluePage ? "soft-blue-mode" : ""} ${tab === "reservation" ? "reservation-flat-mode" : ""} ${isBoardLike ? "board-mode" : ""} ${isTabletMode ? "tablet-kiosk-mode" : ""} ${isFullscreen ? "is-fullscreen" : ""}`}>
      {!isBoardLike ? (
        <header className="app-header user-header-v2">
          <div className="app-brand">
            <span className="brand-mark" aria-hidden="true">DR</span>
            <div className="brand-text">
              <h1>Deep Reservation</h1>
              <p>사내 회의실</p>
            </div>
          </div>
          <div className="tab-group user-tab-group">
            {PUBLIC_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={tab === item.id || (tab === "tablet" && item.id === "board") ? "active" : ""}
                onClick={() => handleTabChange(item.id)}
              >
                <strong>{item.label}</strong>
                <span>{item.hint}</span>
              </button>
            ))}
          </div>
        </header>
      ) : null}

      {renderServerStatusBanner()}
      {!isTabletMode ? renderAlerts() : null}
      {tab === "reservation" ? renderReservationPage() : null}
      {tab === "calendar" ? renderCalendarPage() : null}
      {tab === "board" ? renderBoardWall() : null}
      {tab === "tablet" ? renderTabletBoard() : null}

      {selectedRoom && tab !== "calendar" && tab !== "board" && tab !== "tablet" ? (
        <footer className="foot-note clean-foot-note">
          현재 선택: <strong>{selectedRoom.name}</strong> · {selectedRoom.location}
        </footer>
      ) : null}

      {cancelDialog.reservation ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={closeCancelDialog}>
          <form className="cancel-modal" onSubmit={handleCancelReservation} onMouseDown={(event) => event.stopPropagation()}>
            <div className="cancel-modal-head">
              <p className="eyebrow">Cancel</p>
              <h2>예약을 취소할까요?</h2>
              <p className="sub">예약할 때 입력한 PIN을 입력하면 취소됩니다.</p>
            </div>
            <div className="cancel-modal-summary">
              <strong>{cancelDialog.reservation.purpose}</strong>
              <span>{formatTime(cancelDialog.reservation.start_at)} ~ {formatTime(cancelDialog.reservation.end_at)}</span>
              <small>{cancelDialog.reservation.reserver_name} / {cancelDialog.reservation.team_name}</small>
            </div>
            <label>
              PIN
              <input
                autoFocus
                name="cancel_pin"
                type="password"
                minLength={4}
                maxLength={10}
                value={cancelDialog.pin}
                onChange={(event) => setCancelDialog((prev) => ({ ...prev, pin: event.target.value }))}
                placeholder="예약 PIN"
                required
              />
            </label>
            <div className="cancel-modal-actions">
              <button type="button" onClick={closeCancelDialog} disabled={Boolean(cancelingReservationId)}>닫기</button>
              <button type="submit" className="danger" disabled={Boolean(cancelingReservationId)}>
                {cancelingReservationId ? "취소 중" : "예약 취소"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {floorplanViewer ? (
        <div className="floorplan-viewer-backdrop" role="presentation" onMouseDown={() => setFloorplanViewer(null)}>
          <section className="floorplan-viewer" role="dialog" aria-modal="true" aria-label={`${floorplanViewer.roomName} 회의실 위치`}>
            <div className="floorplan-viewer-head" onMouseDown={(event) => event.stopPropagation()}>
              <div>
                <p>회의실 위치 보기</p>
                <h2>{floorplanViewer.roomName}</h2>
                <span>{floorplanViewer.name}</span>
              </div>
              <button type="button" onClick={() => setFloorplanViewer(null)}>닫기</button>
            </div>
            <div className="floorplan-viewer-body" onMouseDown={(event) => event.stopPropagation()}>
              <img src={floorplanViewer.url} alt={`${floorplanViewer.roomName} 회의실 위치`} />
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
