import { useEffect, useMemo, useRef, useState } from "react";
import {
  cancelAdminReservation,
  checkApiHealth,
  createAdminRoom,
  fetchAdminDashboard,
  fetchAdminReservationLogs,
  fetchAdminReservations,
  fetchAdminRooms,
  fetchFloorplans,
  fetchReservationsRange,
  updateAdminRoom,
} from "./api";
import { FloorPlanMap } from "./components/FloorPlanMap";
import { FloorplanPicker } from "./components/FloorplanPicker";
import { FloorPlansAdmin } from "./components/FloorPlansAdmin";
import { RoomDetail } from "./components/RoomDetail";

const SPACE_ID = "space";
const ADMIN_ACTION_LABEL = {
  created: "예약 생성",
  create_failed: "생성 실패",
  cancelled: "예약 취소",
  cancel_failed: "취소 실패",
  admin_cancelled: "관리자 취소",
};

function SidebarIcon({ type }) {
  const commonProps = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
  };

  if (type === "dashboard") {
    return (
      <svg {...commonProps}>
        <path d="M4 13h6V4H4v9Z" />
        <path d="M14 20h6V4h-6v16Z" />
        <path d="M4 20h6v-3H4v3Z" />
      </svg>
    );
  }

  if (type === "rooms") {
    return (
      <svg {...commonProps}>
        <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
        <path d="M16 8h2a2 2 0 0 1 2 2v11" />
        <path d="M8 7h4" />
        <path d="M8 11h4" />
        <path d="M8 15h4" />
        <path d="M3 21h18" />
      </svg>
    );
  }

  if (type === "add") {
    return (
      <svg {...commonProps}>
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </svg>
    );
  }

  if (type === "reservations") {
    return (
      <svg {...commonProps}>
        <path d="M7 3v4" />
        <path d="M17 3v4" />
        <path d="M4 9h16" />
        <path d="M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Z" />
        <path d="M8 13h3" />
        <path d="M8 17h6" />
      </svg>
    );
  }

  return (
    <svg {...commonProps}>
      <path d="M9 18 3 21V6l6-3 6 3 6-3v15l-6 3-6-3Z" />
      <path d="M9 3v15" />
      <path d="M15 6v15" />
    </svg>
  );
}

function todayDateString() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function dateStringDaysAgo(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDateTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatReservationWindow(startAt, endAt) {
  if (!startAt || !endAt) return "시간 정보 없음";
  return `${formatDateTime(startAt)} - ${formatDateTime(endAt)}`;
}

function buildInitialRoomForm() {
  return {
    name: "",
    location: "",
    floor: SPACE_ID,
    capacity: 8,
    map_x: 50,
    map_y: 50,
    floorplan_id: null,
    floorplan_name: "",
    tablet_width: 1280,
    tablet_height: 800,
  };
}

export default function AdminApp() {
  const initialParams = new URLSearchParams(window.location.search);
  const initialRoomId = initialParams.get("room") || "";

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [adminRooms, setAdminRooms] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [reservationInsights, setReservationInsights] = useState([]);
  const [reservationLogs, setReservationLogs] = useState([]);
  const [adminReservations, setAdminReservations] = useState([]);
  const [adminReservationsLoading, setAdminReservationsLoading] = useState(false);
  const [adminReservationDate, setAdminReservationDate] = useState(todayDateString);
  const [adminReservationRoomId, setAdminReservationRoomId] = useState("all");
  const [adminReservationKeyword, setAdminReservationKeyword] = useState("");
  const [adminReservationStatusFilter, setAdminReservationStatusFilter] = useState("all");
  const [adminCancellingReservationId, setAdminCancellingReservationId] = useState("");
  const [expandedReservationId, setExpandedReservationId] = useState("");
  const [reservationLogLoadingId, setReservationLogLoadingId] = useState("");
  const [reservationLogKeyword, setReservationLogKeyword] = useState("");
  const [reservationLogActionFilter, setReservationLogActionFilter] = useState("all");
  const [detailRoomId, setDetailRoomId] = useState(initialRoomId ? Number(initialRoomId) : null);
  const [adminSubTab, setAdminSubTab] = useState(initialRoomId ? "rooms" : "dashboard");
  const [roomSearch, setRoomSearch] = useState("");
  const [roomStatusFilter, setRoomStatusFilter] = useState("all");
  const [roomFloorplanFilter, setRoomFloorplanFilter] = useState("all");
  const [roomForm, setRoomForm] = useState(buildInitialRoomForm);
  const [floorplanOptions, setFloorplanOptions] = useState([]);
  const [toast, setToast] = useState("");
  const [serverStatus, setServerStatus] = useState("checking");
  const toastTimerRef = useRef(null);

  const detailRoom = useMemo(
    () => adminRooms.find((room) => String(room.id) === String(detailRoomId)),
    [adminRooms, detailRoomId]
  );

  const adminStats = useMemo(() => ({
    total: adminRooms.length,
    active: adminRooms.filter((room) => room.is_active).length,
    inactive: adminRooms.filter((room) => !room.is_active).length,
    tablets: adminRooms.filter((room) => room.tablet_width && room.tablet_height).length,
    floorplans: adminRooms.filter((room) => room.floorplan_id).length,
    missingFloorplans: adminRooms.filter((room) => !room.floorplan_id).length,
  }), [adminRooms]);

  const filteredRooms = useMemo(() => {
    const keyword = roomSearch.trim().toLowerCase();
    return adminRooms.filter((room) => {
      const matchesKeyword = !keyword || [room.name, room.location].some((value) =>
        String(value || "").toLowerCase().includes(keyword)
      );
      const matchesStatus =
        roomStatusFilter === "all" ||
        (roomStatusFilter === "active" && room.is_active) ||
        (roomStatusFilter === "inactive" && !room.is_active);
      const matchesFloorplan =
        roomFloorplanFilter === "all" ||
        (roomFloorplanFilter === "linked" && room.floorplan_id) ||
        (roomFloorplanFilter === "missing" && !room.floorplan_id);
      return matchesKeyword && matchesStatus && matchesFloorplan;
    });
  }, [adminRooms, roomFloorplanFilter, roomSearch, roomStatusFilter]);

  const filteredReservationLogs = useMemo(() => {
    const keyword = reservationLogKeyword.trim().toLowerCase();
    return reservationLogs.filter((item) => {
      const matchesAction = reservationLogActionFilter === "all" || item.action === reservationLogActionFilter;
      const haystack = [
        item.action,
        ADMIN_ACTION_LABEL[item.action],
        item.purpose,
        item.detail,
        item.reserver_name,
        item.team_name,
        item.client_ip,
        item.reservation_id,
        item.room_id,
      ].map((value) => String(value || "").toLowerCase()).join(" ");
      return matchesAction && (!keyword || haystack.includes(keyword));
    });
  }, [reservationLogActionFilter, reservationLogKeyword, reservationLogs]);

  const filteredAdminReservations = useMemo(() => {
    const keyword = adminReservationKeyword.trim().toLowerCase();
    return adminReservations.filter((item) => {
      const matchesStatus =
        adminReservationStatusFilter === "all" ||
        (adminReservationStatusFilter === "active" && !item.cancelled_at) ||
        (adminReservationStatusFilter === "cancelled" && item.cancelled_at);
      const haystack = [
        item.id,
        item.room_id,
        item.room_name,
        item.purpose,
        item.reserver_name,
        item.team_name,
        item.created_ip,
        item.cancelled_ip,
      ].map((value) => String(value || "").toLowerCase()).join(" ");
      return matchesStatus && (!keyword || haystack.includes(keyword));
    });
  }, [adminReservationKeyword, adminReservationStatusFilter, adminReservations]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (detailRoomId) {
      params.set("room", String(detailRoomId));
    } else {
      params.delete("room");
    }
    const query = params.toString();
    window.history.replaceState({}, "", query ? `/admin?${query}` : "/admin");
  }, [detailRoomId]);

  useEffect(() => {
    if (adminSubTab !== "rooms" || loading || adminRooms.length === 0) return;
    const selectedExists = adminRooms.some((room) => String(room.id) === String(detailRoomId));
    if (!selectedExists) {
      setDetailRoomId(adminRooms[0].id);
    }
  }, [adminSubTab, adminRooms, detailRoomId, loading]);

  useEffect(() => {
    void refreshServerStatus();
    void loadAdminData();
    void loadDashboard();
    void loadReservationInsights();
    void loadReservationLogs();
    void loadAdminReservations();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      void refreshServerStatus();
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    void loadFloorplanOptions();
  }, []);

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

  async function loadFloorplanOptions() {
    try {
      const data = await fetchFloorplans(SPACE_ID, { allowFallback: false });
      setFloorplanOptions(data.items || []);
      setRoomForm((prev) => ({
        ...prev,
        floor: SPACE_ID,
      }));
    } catch {
      void refreshServerStatus();
      setFloorplanOptions([]);
      setError("도면 정보를 불러오지 못했습니다. 백엔드 서버가 실행 중인지 확인해주세요.");
    }
  }

  async function loadAdminData() {
    setLoading(true);
    setError("");
    try {
      const roomsData = await fetchAdminRooms();
      setAdminRooms(roomsData.rooms);
    } catch (err) {
      void refreshServerStatus();
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadDashboard() {
    setDashboardLoading(true);
    try {
      setDashboard(await fetchAdminDashboard(todayDateString()));
    } catch {
      void refreshServerStatus();
      setDashboard(null);
    } finally {
      setDashboardLoading(false);
    }
  }

  async function loadReservationInsights() {
    try {
      setReservationInsights(await fetchReservationsRange(dateStringDaysAgo(30), todayDateString()));
    } catch {
      void refreshServerStatus();
      setReservationInsights([]);
    }
  }

  function mergeReservationLogs(logs) {
    setReservationLogs((prev) => {
      const byId = new Map(prev.map((item) => [item.id, item]));
      logs.forEach((item) => byId.set(item.id, item));
      return [...byId.values()].sort((a, b) => {
        const timeGap = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        return timeGap || b.id - a.id;
      });
    });
  }

  async function loadReservationLogs(options = {}) {
    try {
      const logs = await fetchAdminReservationLogs(
        options.limit || 200,
        undefined,
        {
          reservationId: options.reservationId,
          action: options.action,
        }
      );
      if (options.merge) {
        mergeReservationLogs(logs);
      } else {
        setReservationLogs(logs);
      }
    } catch {
      void refreshServerStatus();
      if (!options.merge) {
        setReservationLogs([]);
      }
    }
  }

  async function loadLogsForReservation(reservationId) {
    if (!reservationId) return;
    setReservationLogLoadingId(reservationId);
    try {
      await loadReservationLogs({ reservationId, limit: 200, merge: true });
    } finally {
      setReservationLogLoadingId("");
    }
  }

  async function loadAdminReservations(date = adminReservationDate, roomId = adminReservationRoomId) {
    setAdminReservationsLoading(true);
    try {
      setAdminReservations(await fetchAdminReservations(date, roomId));
    } catch {
      void refreshServerStatus();
      setAdminReservations([]);
    } finally {
      setAdminReservationsLoading(false);
    }
  }

  function showToast(message) {
    setToast(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 2200);
  }

  function goPublic() {
    window.location.href = "/";
  }

  function handleMapClick(x, y) {
    setRoomForm((prev) => ({ ...prev, map_x: x, map_y: y }));
  }

  async function handleCreateRoom(event) {
    event.preventDefault();
    setError("");
    try {
      const created = await createAdminRoom({
        name: roomForm.name,
        location: roomForm.location,
        floor: SPACE_ID,
        capacity: Number(roomForm.capacity),
        map_x: Number(roomForm.map_x),
        map_y: Number(roomForm.map_y),
        floorplan_id: roomForm.floorplan_id,
        floorplan_name: roomForm.floorplan_name,
        tablet_width: Number(roomForm.tablet_width),
        tablet_height: Number(roomForm.tablet_height),
      });

      await loadAdminData();
      await loadDashboard();
      await loadReservationInsights();
      await loadAdminReservations();
      setRoomForm(buildInitialRoomForm());
      setDetailRoomId(created.id);
      setAdminSubTab("rooms");
      showToast("회의실을 추가했습니다.");
    } catch (err) {
      void refreshServerStatus();
      setError(err.message);
    }
  }

  async function handleUpdateRoom(roomId, payload) {
    try {
      await updateAdminRoom(roomId, { ...payload, floor: SPACE_ID });
      await loadAdminData();
      await loadDashboard();
      await loadReservationInsights();
      await loadAdminReservations();
      showToast("회의실 정보를 저장했습니다.");
    } catch (err) {
      void refreshServerStatus();
      setError(err.message);
      throw err;
    }
  }

  async function handleToggleRoomActive(room) {
    try {
      await updateAdminRoom(room.id, {
        name: room.name,
        location: room.location,
        floor: SPACE_ID,
        capacity: room.capacity,
        map_x: room.map_x,
        map_y: room.map_y,
        floorplan_id: room.floorplan_id,
        floorplan_name: room.floorplan_name,
        tablet_width: room.tablet_width ?? 1280,
        tablet_height: room.tablet_height ?? 800,
        is_active: !room.is_active,
      });
      await loadAdminData();
      await loadDashboard();
      await loadReservationInsights();
      await loadAdminReservations();
      showToast(room.is_active ? "회의실을 비활성화했습니다." : "회의실을 활성화했습니다.");
    } catch (err) {
      void refreshServerStatus();
      setError(err.message);
      throw err;
    }
  }

  function openRoom(roomId) {
    setDetailRoomId(roomId);
    setAdminSubTab("rooms");
  }

  async function handleAdminReservationDateChange(value) {
    setAdminReservationDate(value);
    await loadAdminReservations(value, adminReservationRoomId);
  }

  async function handleAdminReservationRoomChange(value) {
    setAdminReservationRoomId(value);
    await loadAdminReservations(adminReservationDate, value);
  }

  async function handleAdminCancelReservation(reservation) {
    if (!reservation || reservation.cancelled_at) return;
    const confirmed = window.confirm(`${reservation.purpose} 예약을 관리자 권한으로 취소할까요?`);
    if (!confirmed) return;

    setAdminCancellingReservationId(reservation.id);
    setError("");
    try {
      await cancelAdminReservation(reservation.id);
      await loadAdminReservations();
      await loadDashboard();
      await loadReservationInsights();
      await loadReservationLogs();
      showToast("예약을 취소했습니다.");
    } catch (err) {
      void refreshServerStatus();
      setError(err.message);
    } finally {
      setAdminCancellingReservationId("");
    }
  }

  function renderServerStatusBanner() {
    if (serverStatus !== "offline") return null;
    return (
      <div className="server-status-banner admin-server-status-banner" role="status" aria-live="assertive">
        <strong>서버 연결이 끊겼습니다.</strong>
        <span>관리 정보가 최신이 아닐 수 있습니다. 백엔드 실행 상태를 확인해주세요.</span>
        <button type="button" onClick={() => { void refreshServerStatus(); }}>
          재확인
        </button>
      </div>
    );
  }

  function renderAdminHeader() {
    return (
      <header className="app-header admin-app-header">
        <div className="app-brand admin-brand">
          <span className="brand-mark" aria-hidden="true">예</span>
          <h1>관리 콘솔</h1>
        </div>
        <div className="admin-header-actions">
          <div className="admin-stats-row">
            <span className="stat-item">전체 <span className="stat-value">{adminStats.total}</span></span>
            <span className="stat-item">활성 <span className="stat-value">{adminStats.active}</span></span>
            <span className="stat-item">비활성 <span className="stat-value">{adminStats.inactive}</span></span>
          </div>
          <button type="button" onClick={goPublic}>공용 화면</button>
        </div>
      </header>
    );
  }

  function renderSidebar() {
    return (
      <aside className="admin-sidebar">
        <nav className="admin-sidebar-nav">
          <button
            type="button"
            className={!detailRoom && adminSubTab === "dashboard" ? "active" : ""}
            onClick={() => { setDetailRoomId(null); setAdminSubTab("dashboard"); }}
          >
            <span className="sidebar-icon"><SidebarIcon type="dashboard" /></span>
            <span>대시보드</span>
          </button>
          <button
            type="button"
            className={detailRoom ? "active" : ""}
            onClick={() => {
              setAdminSubTab("rooms");
              if (adminRooms.length > 0) openRoom(detailRoomId || adminRooms[0].id);
              else setDetailRoomId(null);
            }}
          >
            <span className="sidebar-icon"><SidebarIcon type="rooms" /></span>
            <span>회의실</span>
          </button>
          <button
            type="button"
            className={!detailRoom && adminSubTab === "reservations" ? "active" : ""}
            onClick={() => { setDetailRoomId(null); setAdminSubTab("reservations"); void loadAdminReservations(); }}
          >
            <span className="sidebar-icon"><SidebarIcon type="reservations" /></span>
            <span>예약</span>
          </button>
          <button
            type="button"
            className={!detailRoom && adminSubTab === "register" ? "active" : ""}
            onClick={() => { setDetailRoomId(null); setAdminSubTab("register"); }}
          >
            <span className="sidebar-icon"><SidebarIcon type="add" /></span>
            <span>등록</span>
          </button>
          <button
            type="button"
            className={!detailRoom && adminSubTab === "floors" ? "active" : ""}
            onClick={() => { setDetailRoomId(null); setAdminSubTab("floors"); }}
          >
            <span className="sidebar-icon"><SidebarIcon type="map" /></span>
            <span>도면</span>
          </button>
        </nav>
      </aside>
    );
  }

  function renderDashboard() {
    const roomById = new Map(adminRooms.map((room) => [room.id, room]));
    const roomFrequency = [...reservationInsights.reduce((map, reservation) => {
      const current = map.get(reservation.room_id) || { room_id: reservation.room_id, count: 0, minutes: 0 };
      const start = new Date(reservation.start_at).getTime();
      const end = new Date(reservation.end_at).getTime();
      current.count += 1;
      current.minutes += Math.max(0, Math.round((end - start) / 60000));
      map.set(reservation.room_id, current);
      return map;
    }, new Map()).values()]
      .sort((a, b) => b.count - a.count || b.minutes - a.minutes)
      .slice(0, 5);

    const userFrequency = [...reservationInsights.reduce((map, reservation) => {
      const key = `${reservation.reserver_name || "이름 없음"} / ${reservation.team_name || "팀 없음"}`;
      const current = map.get(key) || { label: key, count: 0, minutes: 0 };
      const start = new Date(reservation.start_at).getTime();
      const end = new Date(reservation.end_at).getTime();
      current.count += 1;
      current.minutes += Math.max(0, Math.round((end - start) / 60000));
      map.set(key, current);
      return map;
    }, new Map()).values()]
      .sort((a, b) => b.count - a.count || b.minutes - a.minutes)
      .slice(0, 5);

    const missingFloorplanRooms = adminRooms.filter((room) => !room.floorplan_id);
    const inactiveRooms = adminRooms.filter((room) => !room.is_active);
    const cancelledReservations = adminReservations.filter((reservation) => reservation.cancelled_at);
    const failedLogs = reservationLogs.filter((log) => log.action === "create_failed" || log.action === "cancel_failed");
    const operationItems = [
      {
        key: "missing-floorplans",
        label: "도면 미연결",
        value: missingFloorplanRooms.length,
        tone: missingFloorplanRooms.length > 0 ? "warning" : "ok",
        helper: missingFloorplanRooms.length > 0 ? "회의실에 도면을 연결하세요." : "모든 회의실에 도면이 연결됐습니다.",
        actionLabel: missingFloorplanRooms.length > 0 ? "미연결 회의실 보기" : "도면 관리",
        onClick: () => {
          setRoomFloorplanFilter(missingFloorplanRooms.length > 0 ? "missing" : "all");
          setRoomStatusFilter("all");
          setAdminSubTab(missingFloorplanRooms.length > 0 ? "rooms" : "floors");
          if (missingFloorplanRooms.length > 0) openRoom(missingFloorplanRooms[0].id);
        },
      },
      {
        key: "inactive-rooms",
        label: "비활성 회의실",
        value: inactiveRooms.length,
        tone: inactiveRooms.length > 0 ? "warning" : "ok",
        helper: inactiveRooms.length > 0 ? "필요하면 바로 활성화하세요." : "비활성 회의실이 없습니다.",
        actionLabel: inactiveRooms.length > 0 ? "비활성 회의실 보기" : "회의실 보기",
        onClick: () => {
          setRoomStatusFilter(inactiveRooms.length > 0 ? "inactive" : "all");
          setRoomFloorplanFilter("all");
          setAdminSubTab("rooms");
          if (inactiveRooms.length > 0) openRoom(inactiveRooms[0].id);
        },
      },
      {
        key: "cancelled-reservations",
        label: "취소 예약",
        value: cancelledReservations.length,
        tone: cancelledReservations.length > 0 ? "notice" : "ok",
        helper: `${adminReservationDate} 기준 예약 취소 이력입니다.`,
        actionLabel: "취소 예약 확인",
        onClick: () => {
          setDetailRoomId(null);
          setAdminSubTab("reservations");
          setAdminReservationStatusFilter("cancelled");
          void loadAdminReservations(adminReservationDate, adminReservationRoomId);
        },
      },
      {
        key: "failed-logs",
        label: "예약 실패 로그",
        value: failedLogs.length,
        tone: failedLogs.length > 0 ? "danger" : "ok",
        helper: failedLogs.length > 0 ? "IP와 입력값을 확인하세요." : "최근 실패 로그가 없습니다.",
        actionLabel: failedLogs.length > 0 ? "실패 로그 보기" : "운영 로그 보기",
        onClick: () => {
          setDetailRoomId(null);
          setAdminSubTab("reservations");
          setReservationLogKeyword("");
          setReservationLogActionFilter(failedLogs.some((log) => log.action === "create_failed") ? "create_failed" : "cancel_failed");
        },
      },
    ];
    const urgentOperationItems = operationItems.filter((item) => item.tone !== "ok" && item.value > 0);
    const primaryOperationItem = urgentOperationItems[0] || operationItems[0];

    const formatHours = (minutes) => `${Math.round((minutes / 60) * 10) / 10}h`;
    return (
      <section className="admin-dashboard">
        <div className="admin-dashboard-hero">
          <div>
            <p className="admin-panel-kicker">Today</p>
            <h2>공간 운영 현황</h2>
            <p className="sub">회의실 등록 상태와 오늘 예약 흐름을 한눈에 확인합니다.</p>
          </div>
          <button type="button" onClick={() => { void loadAdminData(); void loadDashboard(); void loadReservationInsights(); void loadReservationLogs(); void loadAdminReservations(); }}>
            새로고침
          </button>
        </div>

        <div className="admin-dashboard-grid">
          <article className="admin-metric-card">
            <span>전체 회의실</span>
            <strong>{adminStats.total}</strong>
          </article>
          <article className="admin-metric-card">
            <span>활성 회의실</span>
            <strong>{adminStats.active}</strong>
          </article>
          <article className="admin-metric-card">
            <span>오늘 예약</span>
            <strong>{dashboardLoading ? "…" : dashboard?.today_reservations ?? 0}</strong>
          </article>
          <article className="admin-metric-card">
            <span>현재 사용 중</span>
            <strong>{dashboardLoading ? "…" : dashboard?.in_use_rooms ?? 0}</strong>
          </article>
        </div>

        <article className={`panel admin-one-minute-brief ${urgentOperationItems.length > 0 ? "needs-action" : "clear"}`}>
          <div>
            <p className="admin-panel-kicker">1 Minute Route</p>
            <h3>{urgentOperationItems.length > 0 ? "지금 먼저 처리할 항목" : "현재 즉시 조치 항목 없음"}</h3>
            <p className="sub">
              {urgentOperationItems.length > 0
                ? `${primaryOperationItem.label} ${primaryOperationItem.value}건부터 확인하면 됩니다.`
                : "회의실/도면/예약/로그 상태가 안정적입니다. 필요한 메뉴로 바로 이동하세요."}
            </p>
          </div>
          <div className="admin-one-minute-actions" aria-label="관리자 1분 빠른 이동">
            <button type="button" className="primary" onClick={primaryOperationItem.onClick}>
              {urgentOperationItems.length > 0 ? primaryOperationItem.actionLabel : "회의실 상태 보기"}
            </button>
            <button type="button" onClick={() => { setDetailRoomId(null); setAdminSubTab("reservations"); setAdminReservationStatusFilter("all"); void loadAdminReservations(); }}>
              오늘 예약
            </button>
            <button type="button" onClick={() => { setDetailRoomId(null); setRoomFloorplanFilter("missing"); setRoomStatusFilter("all"); setAdminSubTab("rooms"); }}>
              도면 미연결
            </button>
            <button type="button" onClick={() => { setDetailRoomId(null); setAdminSubTab("reservations"); setReservationLogActionFilter("all"); setReservationLogKeyword(""); void loadReservationLogs(); }}>
              운영 로그
            </button>
          </div>
        </article>

        <article className="panel admin-dashboard-panel admin-operation-panel">
          <div className="admin-panel-head">
            <div>
              <h3>1분 운영 체크</h3>
              <p className="sub">수정이 필요한 회의실/도면/예약/로그를 바로 엽니다.</p>
            </div>
            <span className="sub">관리자 빠른 조치</span>
          </div>
          <div className="admin-operation-grid">
            {operationItems.map((item) => (
              <button key={item.key} type="button" className={`admin-operation-card ${item.tone}`} onClick={item.onClick}>
                <span>{item.label}</span>
                <strong>{item.value}</strong>
                <small>{item.helper}</small>
                <em>{item.actionLabel}</em>
              </button>
            ))}
          </div>
        </article>

        <div className="admin-dashboard-columns">
          <article className="panel admin-dashboard-panel">
            <div className="admin-panel-head">
              <h3>최근 30일 예약 빈도</h3>
            </div>
            {roomFrequency.length === 0 ? (
              <p className="sub">최근 30일 예약 데이터가 없습니다.</p>
            ) : (
              <ul className="admin-insight-list">
                {roomFrequency.map((item) => (
                  <li key={item.room_id}>
                    <button type="button" onClick={() => openRoom(item.room_id)}>
                      <span>{roomById.get(item.room_id)?.name || `회의실 ${item.room_id}`}</span>
                      <strong>{item.count}건 · {formatHours(item.minutes)}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="panel admin-dashboard-panel">
            <div className="admin-panel-head">
              <h3>주요 사용자 / 팀</h3>
            </div>
            {userFrequency.length === 0 ? (
              <p className="sub">최근 30일 사용자 데이터가 없습니다.</p>
            ) : (
              <ul className="admin-insight-list">
                {userFrequency.map((item) => (
                  <li key={item.label}>
                    <div className="admin-insight-static">
                      <span>{item.label}</span>
                      <strong>{item.count}건 · {formatHours(item.minutes)}</strong>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </div>

        <article className="panel admin-dashboard-panel admin-log-panel">
          <div className="admin-panel-head">
            <h3>최근 예약 로그</h3>
            <span className="sub">IP 기준 추적</span>
          </div>
          {reservationLogs.length === 0 ? (
            <p className="sub">아직 기록된 예약 로그가 없습니다.</p>
          ) : (
            <ul className="admin-log-list">
              {reservationLogs.slice(0, 8).map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{ADMIN_ACTION_LABEL[item.action] || item.action}</strong>
                    <p className="admin-log-summary">
                      <span>{item.purpose || item.detail || "상세 없음"}</span>
                      {item.room_id ? <span>회의실 {roomById.get(item.room_id)?.name || item.room_id}</span> : null}
                    </p>
                    <p className="admin-log-detail">
                      <span>{formatReservationWindow(item.start_at, item.end_at)}</span>
                      <span>{[item.reserver_name, item.team_name].filter(Boolean).join(" · ") || "예약자 정보 없음"}</span>
                    </p>
                  </div>
                  <div className="admin-log-meta">
                    <span>{item.client_ip || "IP 없음"}</span>
                    <small>{new Date(item.created_at).toLocaleString("ko-KR", { hour12: false })}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="panel admin-dashboard-panel admin-room-overview-panel">
          <div className="admin-panel-head">
            <h3>등록된 회의실</h3>
            <span className="sub">{adminRooms.length}개</span>
          </div>
          {adminRooms.length === 0 ? (
            <p className="sub">등록된 회의실이 없습니다. 왼쪽 등록 메뉴에서 첫 회의실을 추가하세요.</p>
          ) : (
            <div className="admin-room-overview-grid">
              {adminRooms.map((room) => (
                <button key={room.id} type="button" onClick={() => openRoom(room.id)} className="admin-room-overview-card">
                  <span className={`room-nav-dot ${room.is_active ? "on" : "off"}`} />
                  <strong>{room.name}</strong>
                  <small>{room.location} · {room.capacity}명</small>
                </button>
              ))}
            </div>
          )}
        </article>
      </section>
    );
  }

  function renderAdminReservations() {
    const activeCount = adminReservations.filter((item) => !item.cancelled_at).length;
    const cancelledCount = adminReservations.length - activeCount;

    return (
      <section className="admin-reservations-page">
        <div className="admin-dashboard-hero admin-reservation-hero">
          <div>
            <p className="admin-panel-kicker">Reservations</p>
            <h2>예약 관리</h2>
            <p className="sub">날짜와 회의실을 고르면 예약 상태, 입력값, IP, 취소 여부를 바로 확인합니다.</p>
          </div>
          <button type="button" onClick={() => { void loadAdminReservations(); void loadReservationLogs(); }}>
            새로고침
          </button>
        </div>

        <div className="admin-reservation-toolbar panel">
          <label>
            날짜
            <input
              type="date"
              value={adminReservationDate}
              onChange={(event) => { void handleAdminReservationDateChange(event.target.value); }}
            />
          </label>
          <label>
            회의실
            <select
              value={adminReservationRoomId}
              onChange={(event) => { void handleAdminReservationRoomChange(event.target.value); }}
            >
              <option value="all">전체 회의실</option>
              {adminRooms.map((room) => (
                <option key={room.id} value={room.id}>{room.name}</option>
              ))}
            </select>
          </label>
          <label>
            검색
            <input
              type="search"
              placeholder="예약자, 목적, IP, 예약 ID"
              value={adminReservationKeyword}
              onChange={(event) => setAdminReservationKeyword(event.target.value)}
            />
          </label>
          <label>
            상태
            <select
              value={adminReservationStatusFilter}
              onChange={(event) => setAdminReservationStatusFilter(event.target.value)}
            >
              <option value="all">전체 상태</option>
              <option value="active">예약중</option>
              <option value="cancelled">취소됨</option>
            </select>
          </label>
          <div className="admin-reservation-stats">
            <span>활성 <strong>{activeCount}</strong></span>
            <span>취소 <strong>{cancelledCount}</strong></span>
            <span>전체 <strong>{adminReservations.length}</strong></span>
            <span>표시 <strong>{filteredAdminReservations.length}</strong></span>
          </div>
        </div>

        <article className="panel admin-reservation-list-panel">
          <div className="admin-panel-head">
            <h3>예약 목록</h3>
            <span className="sub">{adminReservationsLoading ? "불러오는 중" : `${filteredAdminReservations.length} / ${adminReservations.length}건`}</span>
          </div>

          {adminReservations.length === 0 && !adminReservationsLoading ? (
            <p className="sub">선택한 조건의 예약이 없습니다.</p>
          ) : filteredAdminReservations.length === 0 && !adminReservationsLoading ? (
            <p className="sub">검색 조건에 맞는 예약이 없습니다.</p>
          ) : (
            <ul className="admin-reservation-list">
              {filteredAdminReservations.map((item) => {
                const relatedLogs = reservationLogs.filter((log) => log.reservation_id === item.id);
                const createdLog = relatedLogs.find((log) => log.action === "created");
                const cancellationLogs = relatedLogs.filter((log) => log.action.includes("cancel"));
                const latestUserAgent = relatedLogs.find((log) => log.user_agent)?.user_agent || "";
                const traceCreatedIp = item.created_ip || createdLog?.client_ip || "";
                const traceCancelledIp = item.cancelled_ip || cancellationLogs.find((log) => log.client_ip)?.client_ip || "";

                return (
                <li key={item.id} className={item.cancelled_at ? "cancelled" : ""}>
                  <div className="admin-reservation-time">
                    <strong>{formatDateTime(item.start_at)}</strong>
                    <span>{formatDateTime(item.end_at)}</span>
                  </div>
                  <div className="admin-reservation-main">
                    <div className="admin-reservation-title-row">
                      <strong>{item.purpose}</strong>
                      <span className={`admin-reservation-status ${item.cancelled_at ? "cancelled" : "active"}`}>
                        {item.cancelled_at ? "취소됨" : "예약중"}
                      </span>
                    </div>
                    <p>{item.room_name || `회의실 ${item.room_id}`} · {item.reserver_name} · {item.team_name}</p>
                    <small>
                      생성 IP {item.created_ip || "없음"}
                      {item.cancelled_ip ? ` · 취소 IP ${item.cancelled_ip}` : ""}
                      {item.cancelled_at ? ` · 취소 ${formatDateTime(item.cancelled_at)}` : ""}
                    </small>
                  </div>
                  <div className="admin-reservation-actions">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedReservationId((current) => current === item.id ? "" : item.id);
                        if (expandedReservationId !== item.id) {
                          void loadLogsForReservation(item.id);
                        }
                      }}
                    >
                      {reservationLogLoadingId === item.id ? "로그 확인 중" : expandedReservationId === item.id ? "상세 닫기" : "상세 보기"}
                    </button>
                    <button type="button" onClick={() => openRoom(item.room_id)}>
                      회의실 열기
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => { void handleAdminCancelReservation(item); }}
                      disabled={Boolean(item.cancelled_at) || adminCancellingReservationId === item.id}
                    >
                      {adminCancellingReservationId === item.id ? "취소 중" : item.cancelled_at ? "취소 완료" : "관리자 취소"}
                    </button>
                  </div>
                  {expandedReservationId === item.id ? (
                    <div className="admin-reservation-detail">
                      <div className="admin-reservation-detail-grid">
                        <div>
                          <span>예약 ID</span>
                          <strong>{item.id}</strong>
                        </div>
                        <div>
                          <span>예약 시간</span>
                          <strong>{formatReservationWindow(item.start_at, item.end_at)}</strong>
                        </div>
                        <div>
                          <span>예약자 입력값</span>
                          <strong>{item.reserver_name} · {item.team_name}</strong>
                          <small>{item.purpose}</small>
                        </div>
                        <div>
                          <span>생성 정보</span>
                          <strong>{formatDateTime(item.created_at)}</strong>
                          <small>IP {item.created_ip || "없음"}</small>
                        </div>
                        <div>
                          <span>취소 정보</span>
                          <strong>{item.cancelled_at ? formatDateTime(item.cancelled_at) : "취소 이력 없음"}</strong>
                          <small>IP {item.cancelled_ip || "없음"}</small>
                        </div>
                      </div>
                      <div className="admin-reservation-trace-summary" aria-label="운영 추적 요약">
                        <div>
                          <span>추적 상태</span>
                          <strong>{relatedLogs.length > 0 ? `로그 ${relatedLogs.length}건` : "로그 없음"}</strong>
                          <small>{reservationLogLoadingId === item.id ? "서버에서 직접 확인 중" : "예약 ID 기준"}</small>
                        </div>
                        <div>
                          <span>생성 IP</span>
                          <strong>{traceCreatedIp || "없음"}</strong>
                          <small>{createdLog ? formatDateTime(createdLog.created_at) : formatDateTime(item.created_at)}</small>
                        </div>
                        <div>
                          <span>취소 이력</span>
                          <strong>{item.cancelled_at || cancellationLogs.length > 0 ? "있음" : "없음"}</strong>
                          <small>{traceCancelledIp ? `IP ${traceCancelledIp}` : "취소 IP 없음"}</small>
                        </div>
                        <div className="wide">
                          <span>User-Agent</span>
                          <strong>{latestUserAgent || "없음"}</strong>
                          <small>생성/취소 로그에서 수집</small>
                        </div>
                      </div>
                      <div className="admin-reservation-detail-logs">
                        <div className="admin-reservation-detail-head">
                          <strong>관련 운영 로그</strong>
                          <button
                            type="button"
                            onClick={() => {
                              setReservationLogKeyword(item.id);
                              setReservationLogActionFilter("all");
                            }}
                          >
                            로그에서 검색
                          </button>
                        </div>
                        {reservationLogLoadingId === item.id ? (
                          <p className="sub">이 예약의 운영 로그를 서버에서 직접 확인하는 중입니다.</p>
                        ) : relatedLogs.length === 0 ? (
                          <p className="sub">이 예약에 연결된 운영 로그가 없습니다.</p>
                        ) : (
                          <ul>
                            {relatedLogs.map((log) => (
                              <li key={log.id}>
                                <div>
                                  <strong>{ADMIN_ACTION_LABEL[log.action] || log.action}</strong>
                                  <span>{new Date(log.created_at).toLocaleString("ko-KR", { hour12: false })}</span>
                                </div>
                                <p>{log.detail || log.purpose || "상세 없음"}</p>
                                <small>IP {log.client_ip || "없음"} · {log.user_agent || "User-Agent 없음"}</small>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  ) : null}
                </li>
                );
              })}
            </ul>
          )}
        </article>

        <article className="panel admin-reservation-log-panel">
          <div className="admin-panel-head">
            <div>
              <h3>운영 로그</h3>
              <p className="sub">예약자, 목적, IP, 취소 이력을 검색합니다.</p>
            </div>
            <span className="sub">{filteredReservationLogs.length} / {reservationLogs.length}건</span>
          </div>

          <div className="admin-log-filter-row">
            <input
              type="search"
              placeholder="예약자, 팀, 목적, IP, 예약 ID 검색"
              value={reservationLogKeyword}
              onChange={(event) => setReservationLogKeyword(event.target.value)}
            />
            <select
              value={reservationLogActionFilter}
              onChange={(event) => setReservationLogActionFilter(event.target.value)}
            >
              <option value="all">전체 이력</option>
              <option value="created">예약 생성</option>
              <option value="create_failed">생성 실패</option>
              <option value="cancelled">예약 취소</option>
              <option value="cancel_failed">취소 실패</option>
              <option value="admin_cancelled">관리자 취소</option>
            </select>
          </div>

          {filteredReservationLogs.length === 0 ? (
            <p className="sub">조건에 맞는 운영 로그가 없습니다.</p>
          ) : (
            <ul className="admin-log-list admin-log-list-dense">
              {filteredReservationLogs.slice(0, 20).map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{ADMIN_ACTION_LABEL[item.action] || item.action}</strong>
                    <p className="admin-log-summary">
                      <span>{item.purpose || item.detail || "상세 없음"}</span>
                      {item.room_id ? <span>회의실 {item.room_id}</span> : null}
                      {item.reservation_id ? <span>ID {item.reservation_id.slice(0, 8)}</span> : null}
                    </p>
                    <p className="admin-log-detail">
                      <span>{formatReservationWindow(item.start_at, item.end_at)}</span>
                      <span>{[item.reserver_name, item.team_name].filter(Boolean).join(" · ") || "예약자 정보 없음"}</span>
                    </p>
                  </div>
                  <div className="admin-log-meta">
                    <span>{item.client_ip || "IP 없음"}</span>
                    <small>{new Date(item.created_at).toLocaleString("ko-KR", { hour12: false })}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>
    );
  }

  return (
    <main className="admin-app" style={{ flexDirection: "column" }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        {renderAdminHeader()}
        {renderServerStatusBanner()}
        <div className="admin-shell" style={{ flex: 1 }}>
          {renderSidebar()}
          <nav className="admin-room-nav">
            <p className="room-nav-label">회의실 목록</p>
            <div className="room-nav-controls">
              <input
                type="search"
                placeholder="회의실 검색"
                value={roomSearch}
                onChange={(event) => setRoomSearch(event.target.value)}
              />
              <select value={roomStatusFilter} onChange={(event) => setRoomStatusFilter(event.target.value)}>
                <option value="all">전체 상태</option>
                <option value="active">활성만</option>
                <option value="inactive">비활성만</option>
              </select>
              <select value={roomFloorplanFilter} onChange={(event) => setRoomFloorplanFilter(event.target.value)}>
                <option value="all">전체 도면</option>
                <option value="linked">도면 연결</option>
                <option value="missing">도면 미연결</option>
              </select>
            </div>
            <div className="room-nav-summary">
              <span>도면 연결 <strong>{adminStats.floorplans}</strong></span>
              <span>미연결 <strong>{adminStats.missingFloorplans}</strong></span>
            </div>
            {loading && <p className="sub" style={{ padding: "0 10px", fontSize: "12px" }}>불러오는 중…</p>}
            {!loading && adminRooms.length === 0 ? (
              <p className="sub" style={{ padding: "0 10px", fontSize: "12px" }}>등록된 회의실이 없습니다.</p>
            ) : null}
            {!loading && adminRooms.length > 0 && filteredRooms.length === 0 ? (
              <p className="sub" style={{ padding: "8px 10px", fontSize: "12px" }}>검색 결과가 없습니다.</p>
            ) : null}
            {filteredRooms.map((room) => (
              <button
                key={room.id}
                type="button"
                className={`room-nav-item ${String(room.id) === String(detailRoomId) ? "active" : ""}`}
                onClick={() => openRoom(room.id)}
              >
                <span className={`room-nav-dot ${room.is_active ? "on" : "off"}`} />
                <span>{room.name}</span>
                <small className={`room-nav-floorplan ${room.floorplan_id ? "linked" : "missing"}`}>
                  {room.floorplan_id ? "도면" : "미연결"}
                </small>
              </button>
            ))}
          </nav>

          {detailRoom ? (
            <div className="admin-detail-content">
              <RoomDetail
                room={{ ...detailRoom, floor: SPACE_ID }}
                floorplanOptions={floorplanOptions}
                onRoomUpdated={loadAdminData}
                onUpdateRoom={handleUpdateRoom}
                onToggleActive={handleToggleRoomActive}
              />
            </div>
          ) : (
            <>
              {adminSubTab === "dashboard" ? renderDashboard() : null}
              {adminSubTab === "reservations" ? renderAdminReservations() : null}

              {adminSubTab === "register" && (
                <div className="admin-register-page" style={{ marginTop: 0 }}>
                  <div className="admin-register-header">
                    <h2>회의실 등록</h2>
                    <p className="sub">
                      공간 도면에서 클릭해 회의실 위치를 지정하세요. 도면이 없으면{" "}
                      <button type="button" className="fp-inline-link" onClick={() => setAdminSubTab("floors")}>
                        도면 관리
                      </button>
                      에서 먼저 업로드할 수 있습니다.
                    </p>
                  </div>
                  <div className="admin-register-layout">
                    <div className="admin-register-map panel">
                      <FloorPlanMap
                        floor={SPACE_ID}
                        draftX={roomForm.map_x}
                        draftY={roomForm.map_y}
                        onMapClick={handleMapClick}
                        selectedFloorplanId={roomForm.floorplan_id}
                      />
                    </div>
                    <aside className="admin-register-form-col panel">
                      <form className="form-grid admin-room-form" onSubmit={handleCreateRoom}>
                        <label>
                          회의실명
                          <input
                            value={roomForm.name}
                            onChange={(event) => setRoomForm((prev) => ({ ...prev, name: event.target.value }))}
                            required
                          />
                        </label>
                        <label>
                          위치 설명
                          <input
                            value={roomForm.location}
                            onChange={(event) => setRoomForm((prev) => ({ ...prev, location: event.target.value }))}
                            placeholder="예: 입구 오른쪽, 창가 옆"
                            required
                          />
                        </label>
                        <div className="form-field-full">
                          <div className="field-label-row">
                            <span>도면</span>
                            <small>선택사항</small>
                          </div>
                          <FloorplanPicker
                            value={roomForm.floorplan_id}
                            items={floorplanOptions}
                            onManage={() => setAdminSubTab("floors")}
                            onChange={(selected) => setRoomForm((prev) => ({
                              ...prev,
                              floorplan_id: selected.id,
                              floorplan_name: selected.name,
                            }))}
                          />
                        </div>
                        <label>
                          수용 인원
                          <input
                            type="number" min="1" max="200"
                            value={roomForm.capacity}
                            onChange={(event) => setRoomForm((prev) => ({ ...prev, capacity: Number(event.target.value) }))}
                            required
                          />
                        </label>
                        <label>
                          태블릿 너비
                          <input
                            type="number" min="600" max="3840"
                            value={roomForm.tablet_width}
                            onChange={(event) => setRoomForm((prev) => ({ ...prev, tablet_width: Number(event.target.value) }))}
                            required
                          />
                        </label>
                        <label>
                          태블릿 높이
                          <input
                            type="number" min="400" max="2160"
                            value={roomForm.tablet_height}
                            onChange={(event) => setRoomForm((prev) => ({ ...prev, tablet_height: Number(event.target.value) }))}
                            required
                          />
                        </label>
                        <button type="submit" className="submit" style={{ marginTop: "var(--sp-sm)" }}>회의실 추가</button>
                      </form>
                    </aside>
                  </div>
                </div>
              )}

              {adminSubTab === "floors" && (
                <section className="panel">
                  <h2 style={{ margin: "0 0 4px" }}>도면 관리</h2>
                  <p className="sub" style={{ marginBottom: "24px" }}>
                    전체 공간 도면을 등록하고, 운영에 사용할 활성 도면 1장을 선택합니다.
                  </p>
                  <FloorPlansAdmin
                    adminPin=""
                    onChanged={loadFloorplanOptions}
                    onNotice={showToast}
                  />
                </section>
              )}
            </>
          )}
        </div>
        {error ? <p className="error" style={{ margin: "var(--sp-base) var(--sp-xl)" }}>{typeof error === "string" ? error : (error?.message ?? String(error))}</p> : null}
        {toast ? <div className="admin-toast" role="status">{toast}</div> : null}
      </div>
    </main>
  );
}




