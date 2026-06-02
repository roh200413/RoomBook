const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";
const STATIC_BASE_URL = API_BASE_URL.replace("/api/v1", "");
const BUILTIN_FLOORPLAN_MANIFEST = {
  floors: {
    "space": {
      active_id: "sample-main",
      items: [
        {
          id: "sample-main",
          filename: "1f__sample-main.svg",
          name: "기본 공간 도면",
          uploaded_at: "2026-05-30T09:00:00+09:00",
        },
        {
          id: "sample-collab",
          filename: "1f__sample-collab.svg",
          name: "협업형 공간 도면",
          uploaded_at: "2026-05-30T09:10:00+09:00",
        },
      ],
    },
    "1f": {
      active_id: "sample-main",
      items: [
        {
          id: "sample-main",
          filename: "1f__sample-main.svg",
          name: "1F 기본 배치안",
          uploaded_at: "2026-05-30T09:00:00+09:00",
        },
        {
          id: "sample-collab",
          filename: "1f__sample-collab.svg",
          name: "1F 협업형 배치안",
          uploaded_at: "2026-05-30T09:10:00+09:00",
        },
      ],
    },
    "2f": {
      active_id: "sample-lab",
      items: [
        {
          id: "sample-lab",
          filename: "2f__sample-lab.svg",
          name: "2F 연구실 배치안",
          uploaded_at: "2026-05-30T09:20:00+09:00",
        },
      ],
    },
  },
};

function normalizeFloorKey(floor) {
  return String(floor || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
}

async function fetchFloorplanManifest() {
  try {
    const response = await fetch(`${STATIC_BASE_URL}/static/floorplans/manifest.json`);
    if (!response.ok) {
      throw new Error("Floorplan manifest not available.");
    }
    return response.json();
  } catch {
    return BUILTIN_FLOORPLAN_MANIFEST;
  }
}

async function buildFloorplansFromManifest(floor) {
  const manifest = await fetchFloorplanManifest();
  const floorKey = normalizeFloorKey(floor);
  const floorState = manifest?.floors?.[floorKey];
  const items = (floorState?.items || []).map((item) => ({
    ...item,
    floor,
    url: `/static/floorplans/${item.filename}`,
  }));
  return {
    floor,
    active_id: floorState?.active_id || items[0]?.id || null,
    items,
  };
}

async function request(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const { headers: optionHeaders, ...restOptions } = options;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...restOptions,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(optionHeaders || {}),
    },
  });

  if (!response.ok) {
    let message = "Request failed.";
    try {
      const payload = await response.json();
      if (payload.detail) {
        if (typeof payload.detail === "string") {
          message = payload.detail;
        } else if (Array.isArray(payload.detail)) {
          message = payload.detail.map((item) => item.msg || String(item)).join(", ");
        } else {
          message = JSON.stringify(payload.detail);
        }
      }
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return null;
  }
  return response.json();
}

export async function checkApiHealth(timeoutMs = 3000) {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${STATIC_BASE_URL}/`, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`health check failed: ${response.status}`);
    }
    return true;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

function adminHeaders(adminPin) {
  return adminPin ? { "X-Admin-Pin": adminPin } : {};
}

export function fetchRooms() {
  return request("/rooms");
}

export function fetchReservations(roomId, date) {
  return request(`/reservations?room_id=${roomId}&date=${date}`);
}

export function createReservation(payload) {
  return request("/reservations", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function cancelReservation(reservationId, pin) {
  return request(`/reservations/${reservationId}`, {
    method: "DELETE",
    body: JSON.stringify({ pin })
  });
}

export function fetchAdminDashboard(date, adminPin) {
  return request(`/admin/dashboard?date=${date}`, {
    headers: adminHeaders(adminPin)
  });
}

export function fetchAdminReservationLogs(limit = 50, adminPin, filters = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (filters.reservationId) {
    params.set("reservation_id", String(filters.reservationId));
  }
  if (filters.action && filters.action !== "all") {
    params.set("action", String(filters.action));
  }
  return request(`/admin/reservation-logs?${params.toString()}`, {
    headers: adminHeaders(adminPin)
  });
}

export function fetchAdminReservations(date, roomId = "", adminPin) {
  const params = new URLSearchParams({ date, include_cancelled: "true" });
  if (roomId && roomId !== "all") {
    params.set("room_id", String(roomId));
  }
  return request(`/admin/reservations?${params.toString()}`, {
    headers: adminHeaders(adminPin)
  });
}

export function cancelAdminReservation(reservationId, adminPin) {
  return request(`/admin/reservations/${reservationId}/cancel`, {
    method: "PATCH",
    headers: adminHeaders(adminPin)
  });
}

export function fetchAdminRooms(adminPin) {
  return request("/admin/rooms", {
    headers: adminHeaders(adminPin)
  });
}

export function createAdminRoom(payload, adminPin) {
  return request("/admin/rooms", {
    method: "POST",
    headers: adminHeaders(adminPin),
    body: JSON.stringify(payload)
  });
}

export function updateAdminRoom(roomId, payload, adminPin) {
  return request(`/admin/rooms/${roomId}`, {
    method: "PATCH",
    headers: adminHeaders(adminPin),
    body: JSON.stringify(payload)
  });
}

export function fetchRoomBoard(roomId, date) {
  return request(`/boards/rooms/${roomId}?date=${date}`);
}

export function fetchReservationsRange(startDate, endDate) {
  return request(`/reservations/range?start_date=${startDate}&end_date=${endDate}`);
}

export function fetchFloorplans(floor, options = {}) {
  const { allowFallback = true } = options;
  const path = normalizeFloorKey(floor) === "space"
    ? "/floorplans"
    : `/floors/${encodeURIComponent(floor)}/floorplans`;
  return request(path)
    .then(async (data) => {
      if ((data?.items || []).length > 0) {
        return data;
      }
      if (!allowFallback) {
        return data;
      }
      return buildFloorplansFromManifest(floor);
    })
    .catch(async (error) => {
    if (!allowFallback) {
      throw error;
    }
    try {
      return await buildFloorplansFromManifest(floor);
    } catch {
      throw error;
    }
  });
}

export async function fetchFloorplanUrl(floor) {
  try {
    const path = normalizeFloorKey(floor) === "space"
      ? "/floorplans/active-url"
      : `/floors/${encodeURIComponent(floor)}/floorplan-url`;
    const data = await request(path);
    if (data?.url) {
      return data;
    }
    const fallback = await buildFloorplansFromManifest(floor);
    const active = fallback.items.find((item) => item.id === fallback.active_id) || fallback.items[0];
    return { url: active?.url || null, active_id: active?.id || null };
  } catch (error) {
    try {
      const fallback = await buildFloorplansFromManifest(floor);
      const active = fallback.items.find((item) => item.id === fallback.active_id) || fallback.items[0];
      return { url: active?.url || null, active_id: active?.id || null };
    } catch {
      throw error;
    }
  }
}

export function uploadFloorplan(floor, file, adminPin, name = "") {
  const form = new FormData();
  form.append("file", file);
  if (name) {
    form.append("name", name);
  }
  const path = normalizeFloorKey(floor) === "space"
    ? "/admin/floorplans"
    : `/admin/floors/${encodeURIComponent(floor)}/floorplans`;
  return request(path, {
    method: "POST",
    headers: adminHeaders(adminPin),
    body: form,
  }).catch((error) => {
    if (!String(error.message).includes("404")) {
      throw error;
    }
    return request(`/admin/floors/${encodeURIComponent(floor)}/floorplan`, {
      method: "POST",
      headers: adminHeaders(adminPin),
      body: form,
    });
  });
}

export function activateFloorplan(floor, floorplanId, adminPin) {
  const path = normalizeFloorKey(floor) === "space"
    ? `/admin/floorplans/${encodeURIComponent(floorplanId)}/activate`
    : `/admin/floors/${encodeURIComponent(floor)}/floorplans/${encodeURIComponent(floorplanId)}/activate`;
  return request(path, {
    method: "PATCH",
    headers: adminHeaders(adminPin)
  }).catch((error) => {
    if (String(error.message).includes("404")) {
      throw new Error("현재 실행 중인 백엔드는 다중 도면 관리 API를 아직 사용하지 않고 있습니다. 백엔드 재시작 후 다시 시도해주세요.");
    }
    throw error;
  });
}

export function deleteFloorplan(floor, floorplanId, adminPin) {
  const path = normalizeFloorKey(floor) === "space"
    ? `/admin/floorplans/${encodeURIComponent(floorplanId)}`
    : `/admin/floors/${encodeURIComponent(floor)}/floorplans/${encodeURIComponent(floorplanId)}`;
  return request(path, {
    method: "DELETE",
    headers: adminHeaders(adminPin)
  }).catch((error) => {
    if (String(error.message).includes("404")) {
      throw new Error("현재 실행 중인 백엔드는 다중 도면 관리 API를 아직 사용하지 않고 있습니다. 백엔드 재시작 후 다시 시도해주세요.");
    }
    throw error;
  });
}
