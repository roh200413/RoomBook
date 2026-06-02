import { useEffect, useMemo, useState } from "react";
import { fetchReservationsRange } from "../api";

const HOUR_START = 8;
const HOUR_END = 22;
const HOURS = Array.from({ length: HOUR_END - HOUR_START }, (_, index) => HOUR_START + index);
const HOUR_PX = 58;
const DOW_KO = ["일", "월", "화", "수", "목", "금", "토"];
const MONTH_KO = ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"];
const PALETTE = ["#2563eb", "#059669", "#f59e0b", "#e11d48", "#7c3aed", "#0891b2", "#ea580c", "#16a34a"];

function toDateKey(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getMondayOf(date) {
  const target = new Date(date);
  const day = target.getDay();
  target.setDate(target.getDate() - (day === 0 ? 6 : day - 1));
  target.setHours(0, 0, 0, 0);
  return target;
}

function getWeekDates(monday) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(date.getDate() + index);
    return date;
  });
}

function getMonthGrid(year, month) {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const leadDays = first.getDay() === 0 ? 6 : first.getDay() - 1;
  const cells = [];

  for (let index = 0; index < leadDays; index += 1) {
    cells.push({ date: new Date(year, month, 1 - leadDays + index), current: false });
  }
  for (let day = 1; day <= last.getDate(); day += 1) {
    cells.push({ date: new Date(year, month, day), current: true });
  }
  while (cells.length % 7 !== 0) {
    const prev = cells[cells.length - 1].date;
    cells.push({ date: new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1), current: false });
  }
  return cells;
}

function formatTime(value) {
  return new Date(value).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function getClippedEventRange(reservation) {
  const start = new Date(reservation.start_at);
  const end = new Date(reservation.end_at);
  const startHour = start.getHours() + start.getMinutes() / 60;
  const endHour = end.getHours() + end.getMinutes() / 60;
  const clippedStart = Math.max(startHour, HOUR_START);
  const clippedEnd = Math.min(endHour, HOUR_END);
  if (clippedEnd <= clippedStart) return null;

  return {
    reservation,
    start: clippedStart,
    end: clippedEnd,
    top: (clippedStart - HOUR_START) * HOUR_PX,
    height: Math.max((clippedEnd - clippedStart) * HOUR_PX, 54),
  };
}

function assignOverlapLanes(group) {
  const columnEnds = [];
  const assigned = group.map((event) => {
    let lane = columnEnds.findIndex((end) => end <= event.start);
    if (lane === -1) {
      lane = columnEnds.length;
      columnEnds.push(event.end);
    } else {
      columnEnds[lane] = event.end;
    }
    return { ...event, lane };
  });

  const laneCount = Math.max(columnEnds.length, 1);
  return assigned.map((event) => ({ ...event, laneCount }));
}

function buildWeekEventLayouts(dayReservations) {
  const events = dayReservations
    .map(getClippedEventRange)
    .filter(Boolean)
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const layouts = [];
  let group = [];
  let groupEnd = -Infinity;

  events.forEach((event) => {
    if (group.length === 0 || event.start < groupEnd) {
      group.push(event);
      groupEnd = Math.max(groupEnd, event.end);
      return;
    }

    layouts.push(...assignOverlapLanes(group));
    group = [event];
    groupEnd = event.end;
  });

  if (group.length > 0) layouts.push(...assignOverlapLanes(group));
  return layouts;
}

export function CalendarView({ rooms, onOpenReservation }) {
  const today = useMemo(() => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date;
  }, []);

  const [view, setView] = useState("week");
  const [monday, setMonday] = useState(() => getMondayOf(today));
  const [calMonth, setCalMonth] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(false);

  const roomColorMap = useMemo(() => {
    const map = {};
    rooms.forEach((room, index) => {
      map[room.id] = PALETTE[index % PALETTE.length];
    });
    return map;
  }, [rooms]);

  const roomById = useMemo(() => new Map(rooms.map((room) => [room.id, room])), [rooms]);
  const weekDates = useMemo(() => getWeekDates(monday), [monday]);
  const monthGrid = useMemo(() => getMonthGrid(calMonth.year, calMonth.month), [calMonth]);
  const todayKey = toDateKey(today);

  useEffect(() => {
    let startDate;
    let endDate;

    if (view === "week") {
      startDate = toDateKey(weekDates[0]);
      endDate = toDateKey(weekDates[6]);
    } else {
      const first = monthGrid.find((cell) => cell.current)?.date;
      const last = [...monthGrid].reverse().find((cell) => cell.current)?.date;
      if (!first || !last) return;
      startDate = toDateKey(first);
      endDate = toDateKey(last);
    }

    setLoading(true);
    fetchReservationsRange(startDate, endDate)
      .then(setReservations)
      .catch(() => setReservations([]))
      .finally(() => setLoading(false));
  }, [view, monday, calMonth, weekDates, monthGrid]);

  const reservationsByDate = useMemo(() => {
    const map = {};
    reservations.forEach((reservation) => {
      const key = toDateKey(new Date(reservation.start_at));
      if (!map[key]) map[key] = [];
      map[key].push(reservation);
    });
    Object.values(map).forEach((items) => {
      items.sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
    });
    return map;
  }, [reservations]);

  function moveWeek(days) {
    setMonday((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + days);
      return next;
    });
  }

  function moveMonth(delta) {
    setCalMonth(({ year, month }) => {
      const next = new Date(year, month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  return (
    <div className="cal-wrap clean-calendar">
      <div className="cal-mini-head">
        <div>
          <p className="eyebrow">Calendar</p>
          <h2>전체 예약 캘린더</h2>
        </div>
        <span>회의실별 예약 흐름을 주간 또는 월간으로 확인합니다.</span>
      </div>

      <div className="cal-toolbar">
        <div className="tab-group compact-tabs">
          <button type="button" className={view === "week" ? "active" : ""} onClick={() => setView("week")}>
            주간
          </button>
          <button type="button" className={view === "month" ? "active" : ""} onClick={() => setView("month")}>
            월간
          </button>
        </div>

        {view === "week" ? (
          <div className="cal-nav">
            <button type="button" className="cal-nav-btn" onClick={() => moveWeek(-7)}>‹</button>
            <span className="cal-nav-label">
              {weekDates[0].getFullYear()}년 {MONTH_KO[weekDates[0].getMonth()]} {weekDates[0].getDate()}일 - {weekDates[6].getDate()}일
            </span>
            <button type="button" className="cal-nav-btn" onClick={() => moveWeek(7)}>›</button>
          </div>
        ) : (
          <div className="cal-nav">
            <button type="button" className="cal-nav-btn" onClick={() => moveMonth(-1)}>‹</button>
            <span className="cal-nav-label">{calMonth.year}년 {MONTH_KO[calMonth.month]}</span>
            <button type="button" className="cal-nav-btn" onClick={() => moveMonth(1)}>›</button>
          </div>
        )}

        <div className="cal-legend">
          {rooms.map((room) => (
            <span key={room.id} className="cal-legend-item">
              <span className="cal-legend-dot" style={{ background: roomColorMap[room.id] }} />
              {room.name}
            </span>
          ))}
        </div>
      </div>

      {loading ? <p className="calendar-loading">예약을 불러오는 중입니다.</p> : null}

      {view === "week" ? (
        <div className="cal-week-outer">
          <div className="cal-week-header">
            <div className="cal-gutter-cell" />
            {weekDates.map((date) => {
              const key = toDateKey(date);
              const count = (reservationsByDate[key] || []).length;
              return (
                <div key={key} className={`cal-day-header ${key === todayKey ? "is-today" : ""}`}>
                  <span className="cal-dow">{DOW_KO[date.getDay()]}</span>
                  <span className={`cal-date-num ${key === todayKey ? "today-pill" : ""}`}>{date.getDate()}</span>
                  {count > 0 ? <span className="cal-day-count">{count}건</span> : <span className="cal-day-count muted">비어 있음</span>}
                </div>
              );
            })}
          </div>

          <div className="cal-week-body">
            <div className="cal-gutter">
              {HOURS.map((hour) => (
                <div key={hour} className="cal-gutter-cell" style={{ height: `${HOUR_PX}px` }}>
                  {String(hour).padStart(2, "0")}:00
                </div>
              ))}
            </div>

            {weekDates.map((date) => {
              const key = toDateKey(date);
              const dayReservations = reservationsByDate[key] || [];
              const dayEventLayouts = buildWeekEventLayouts(dayReservations);
              return (
                <div key={key} className={`cal-day-col ${key === todayKey ? "is-today-col" : ""}`} style={{ height: `${HOUR_PX * HOURS.length}px` }}>
                  {HOURS.map((hour) => <div key={hour} className="cal-hour-line" style={{ height: `${HOUR_PX}px` }} />)}
                  {dayEventLayouts.map(({ reservation, top, height, lane, laneCount }) => {
                    const color = roomColorMap[reservation.room_id] || PALETTE[0];
                    const room = roomById.get(reservation.room_id);
                    const eventLeft = `calc(${(lane / laneCount) * 100}% + 2px)`;
                    const eventWidth = `calc(${100 / laneCount}% - 4px)`;

                    return (
                      <button
                        type="button"
                        key={reservation.id}
                        className={`cal-event ${laneCount > 1 ? "is-overlap" : ""}`}
                        onClick={() => onOpenReservation?.(reservation)}
                        style={{
                          top,
                          height,
                          "--cal-event-left": eventLeft,
                          "--cal-event-width": eventWidth,
                          background: `${color}18`,
                          borderLeftColor: color,
                        }}
                      >
                        <span className="cal-event-title" style={{ color }}>{reservation.purpose}</span>
                        <span className="cal-event-room">{room?.name || "회의실"}</span>
                        <span className="cal-event-time">{formatTime(reservation.start_at)}-{formatTime(reservation.end_at)}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="cal-month-grid">
          {["월", "화", "수", "목", "금", "토", "일"].map((day) => (
            <div key={day} className="cal-month-dow">{day}</div>
          ))}
          {monthGrid.map(({ date, current }, index) => {
            const key = toDateKey(date);
            const items = reservationsByDate[key] || [];
            const shown = items.slice(0, 3);
            const extra = items.length - shown.length;
            return (
              <div key={`${key}-${index}`} className={`cal-month-cell ${current ? "" : "other-month"} ${key === todayKey ? "is-today" : ""}`}>
                <span className={`cal-month-num ${key === todayKey ? "today-pill" : ""}`}>{date.getDate()}</span>
                {shown.map((reservation) => {
                  const color = roomColorMap[reservation.room_id] || PALETTE[0];
                  const room = roomById.get(reservation.room_id);
                  return (
                    <button
                      key={reservation.id}
                      type="button"
                      className="cal-month-event"
                      onClick={() => onOpenReservation?.(reservation)}
                      style={{ borderLeftColor: color, background: `${color}16`, color }}
                    >
                      <span className="cal-event-title" style={{ color }}>{reservation.purpose}</span>
                      <span className="cal-event-room">{room?.name || "회의실"}</span>
                      <span className="cal-event-time">{formatTime(reservation.start_at)}-{formatTime(reservation.end_at)}</span>
                    </button>
                  );
                })}
                {extra > 0 ? <div className="cal-month-more">+{extra}건 더 있음</div> : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
