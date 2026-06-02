import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.application.use_cases.cancel_reservation import CancelReservationCommand, CancelReservationUseCase
from app.application.use_cases.create_reservation import CreateReservationCommand, CreateReservationUseCase
from app.application.use_cases.get_room_board import GetRoomBoardUseCase
from app.infrastructure.db.base import Base
from app.infrastructure.db.models import ReservationAuditLogModel, ReservationModel, RoomModel
from app.infrastructure.db.repositories import SqlAlchemyReservationRepository, SqlAlchemyRoomRepository
from app.presentation.api.v1.routers.admin import cancel_admin_reservation, list_admin_reservations, list_reservation_logs
from app.presentation.api.v1.routers.reservations import write_reservation_log


class ReservationQualityGateTest(unittest.TestCase):
    def make_session_factory(self, db_path):
        engine = create_engine(
            f"sqlite:///{db_path}",
            connect_args={"check_same_thread": False},
            poolclass=NullPool,
        )
        Base.metadata.create_all(bind=engine)
        return sessionmaker(bind=engine, autocommit=False, autoflush=False, class_=Session)

    def seed_room(self, db, name="QA-101"):
        room = RoomModel(
            name=name,
            location="QA Zone",
            floor="space",
            capacity=8,
            map_x=50,
            map_y=50,
            is_active=True,
            tablet_width=1280,
            tablet_height=800,
        )
        db.add(room)
        db.commit()
        db.refresh(room)
        return room

    def create_reservation(self, db, room_id, start_at, end_at, pin="1234", client_ip="203.0.113.10"):
        use_case = CreateReservationUseCase(
            SqlAlchemyRoomRepository(db),
            SqlAlchemyReservationRepository(db),
        )
        return use_case.execute(
            CreateReservationCommand(
                room_id=room_id,
                reserver_name="노승희",
                team_name="AI팀",
                purpose="스프린트",
                start_at=start_at,
                end_at=end_at,
                pin=pin,
                client_ip=client_ip,
            )
        )

    def test_reservation_conflict_blocks_overlap_but_allows_adjacent_and_cancelled_slot(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            SessionLocal = self.make_session_factory(f"{temp_dir}/reservation.db")
            db = SessionLocal()
            try:
                room = self.seed_room(db)
                first = self.create_reservation(
                    db,
                    room.id,
                    datetime(2099, 1, 10, 10, 0),
                    datetime(2099, 1, 10, 11, 0),
                )

                with self.assertRaisesRegex(ValueError, "time slot conflict"):
                    self.create_reservation(
                        db,
                        room.id,
                        datetime(2099, 1, 10, 10, 30),
                        datetime(2099, 1, 10, 11, 30),
                    )

                adjacent = self.create_reservation(
                    db,
                    room.id,
                    datetime(2099, 1, 10, 11, 0),
                    datetime(2099, 1, 10, 11, 30),
                )
                self.assertEqual(adjacent.start_at, datetime(2099, 1, 10, 11, 0))

                cancelled = CancelReservationUseCase(SqlAlchemyReservationRepository(db)).execute(
                    CancelReservationCommand(
                        reservation_id=first.id,
                        pin="1234",
                        client_ip="203.0.113.20",
                    )
                )
                self.assertIsNotNone(cancelled.cancelled_at)
                self.assertEqual(cancelled.cancelled_ip, "203.0.113.20")

                rebooked = self.create_reservation(
                    db,
                    room.id,
                    datetime(2099, 1, 10, 10, 15),
                    datetime(2099, 1, 10, 10, 45),
                    client_ip="203.0.113.30",
                )
                self.assertEqual(rebooked.created_ip, "203.0.113.30")
            finally:
                db.close()

    def test_reservations_survive_new_database_session(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = f"{temp_dir}/persistent.db"
            SessionLocal = self.make_session_factory(db_path)
            db = SessionLocal()
            try:
                room = self.seed_room(db, "QA-PERSIST")
                created = self.create_reservation(
                    db,
                    room.id,
                    datetime(2099, 2, 1, 9, 0),
                    datetime(2099, 2, 1, 10, 0),
                    client_ip="198.51.100.10",
                )
                created_id = created.id
                room_id = room.id
            finally:
                db.close()

            ReopenedSessionLocal = self.make_session_factory(db_path)
            reopened = ReopenedSessionLocal()
            try:
                persisted = reopened.get(ReservationModel, created_id)
                self.assertIsNotNone(persisted)
                self.assertEqual(persisted.room_id, room_id)
                self.assertEqual(persisted.purpose, "스프린트")
                self.assertEqual(persisted.created_ip, "198.51.100.10")

                reservations = SqlAlchemyReservationRepository(reopened).list_for_day(
                    room_id,
                    datetime(2099, 2, 1, 0, 0),
                    datetime(2099, 2, 2, 0, 0),
                )
                self.assertEqual([item.id for item in reservations], [created_id])
            finally:
                reopened.close()

    def test_audit_log_keeps_reserver_time_ip_user_agent_and_cancel_history(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            SessionLocal = self.make_session_factory(f"{temp_dir}/audit.db")
            db = SessionLocal()
            try:
                room = self.seed_room(db, "QA-AUDIT")
                reservation = self.create_reservation(
                    db,
                    room.id,
                    datetime(2099, 3, 1, 13, 0),
                    datetime(2099, 3, 1, 14, 0),
                    client_ip="192.0.2.10",
                )
                fake_request = SimpleNamespace(
                    headers={
                        "x-forwarded-for": "192.0.2.44, 10.0.0.1",
                        "user-agent": "DeepReservation-QA/1.0",
                    },
                    client=SimpleNamespace(host="127.0.0.1"),
                )

                write_reservation_log(
                    db,
                    action="cancelled",
                    request=fake_request,
                    reservation_id=reservation.id,
                    room_id=room.id,
                    reserver_name=reservation.reserver_name,
                    team_name=reservation.team_name,
                    purpose=reservation.purpose,
                    start_at=reservation.start_at,
                    end_at=reservation.end_at,
                    detail="reservation cancelled",
                )

                log = db.scalars(select(ReservationAuditLogModel)).one()
                self.assertEqual(log.action, "cancelled")
                self.assertEqual(log.reservation_id, reservation.id)
                self.assertEqual(log.room_id, room.id)
                self.assertEqual(log.reserver_name, "노승희")
                self.assertEqual(log.team_name, "AI팀")
                self.assertEqual(log.purpose, "스프린트")
                self.assertEqual(log.start_at, datetime(2099, 3, 1, 13, 0))
                self.assertEqual(log.end_at, datetime(2099, 3, 1, 14, 0))
                self.assertEqual(log.client_ip, "192.0.2.44")
                self.assertEqual(log.user_agent, "DeepReservation-QA/1.0")
                self.assertEqual(log.detail, "reservation cancelled")
            finally:
                db.close()

    def test_admin_can_list_and_cancel_reservation_with_audit_log(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            SessionLocal = self.make_session_factory(f"{temp_dir}/admin_reservations.db")
            db = SessionLocal()
            try:
                room = self.seed_room(db, "QA-ADMIN")
                reservation = self.create_reservation(
                    db,
                    room.id,
                    datetime(2099, 4, 1, 15, 0),
                    datetime(2099, 4, 1, 16, 0),
                    client_ip="198.51.100.30",
                )

                listed = list_admin_reservations(date="2099-04-01", room_id=room.id, db=db)
                self.assertEqual(len(listed), 1)
                self.assertEqual(listed[0].id, reservation.id)
                self.assertEqual(listed[0].room_name, "QA-ADMIN")
                self.assertEqual(listed[0].created_ip, "198.51.100.30")

                fake_request = SimpleNamespace(
                    headers={
                        "x-real-ip": "198.51.100.99",
                        "user-agent": "DeepReservation-Admin-QA/1.0",
                    },
                    client=SimpleNamespace(host="127.0.0.1"),
                )
                cancelled = cancel_admin_reservation(fake_request, reservation.id, db=db)
                self.assertIsNotNone(cancelled.cancelled_at)
                self.assertEqual(cancelled.cancelled_ip, "198.51.100.99")

                logs = db.scalars(select(ReservationAuditLogModel).order_by(ReservationAuditLogModel.id.asc())).all()
                self.assertEqual(logs[-1].action, "admin_cancelled")
                self.assertEqual(logs[-1].reservation_id, reservation.id)
                self.assertEqual(logs[-1].client_ip, "198.51.100.99")
                self.assertEqual(logs[-1].user_agent, "DeepReservation-Admin-QA/1.0")

                related_logs = list_reservation_logs(limit=50, reservation_id=reservation.id, action=None, db=db)
                self.assertEqual([item.reservation_id for item in related_logs], [reservation.id])
                self.assertEqual(related_logs[0].action, "admin_cancelled")
                self.assertEqual(related_logs[0].client_ip, "198.51.100.99")
            finally:
                db.close()

    def test_room_board_reports_current_next_and_remaining_reservations(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            SessionLocal = self.make_session_factory(f"{temp_dir}/room_board.db")
            db = SessionLocal()
            try:
                room = self.seed_room(db, "QA-BOARD")
                now = datetime(2099, 5, 1, 12, 0)
                current = self.create_reservation(
                    db,
                    room.id,
                    now - timedelta(minutes=10),
                    now + timedelta(minutes=10),
                    client_ip="203.0.113.41",
                )
                next_item = self.create_reservation(
                    db,
                    room.id,
                    now + timedelta(minutes=30),
                    now + timedelta(minutes=60),
                    client_ip="203.0.113.42",
                )
                cancelled = self.create_reservation(
                    db,
                    room.id,
                    now + timedelta(minutes=90),
                    now + timedelta(minutes=120),
                    client_ip="203.0.113.43",
                )
                CancelReservationUseCase(SqlAlchemyReservationRepository(db)).execute(
                    CancelReservationCommand(
                        reservation_id=cancelled.id,
                        pin="1234",
                        client_ip="203.0.113.44",
                    )
                )

                board = GetRoomBoardUseCase(
                    SqlAlchemyRoomRepository(db),
                    SqlAlchemyReservationRepository(db),
                ).execute(room.id, now)

                self.assertEqual(board.status, "in_use")
                self.assertEqual(board.now_reservation.id, current.id)
                self.assertEqual(board.next_reservation.id, next_item.id)
                self.assertEqual([item.id for item in board.today_reservations], [current.id, next_item.id])
            finally:
                db.close()


class FrontendServerOutageQualityGateTest(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[2]
        self.user_app = (root / "frontend" / "src" / "App.jsx").read_text(encoding="utf-8")
        self.admin_app = (root / "frontend" / "src" / "AdminApp.jsx").read_text(encoding="utf-8")
        self.api = (root / "frontend" / "src" / "api.js").read_text(encoding="utf-8")
        self.styles = (root / "frontend" / "src" / "styles.css").read_text(encoding="utf-8")
        self.smoke_test = (root / "scripts" / "smoke_test.ps1").read_text(encoding="utf-8")
        self.release_check = (root / "scripts" / "release_check.ps1").read_text(encoding="utf-8")
        self.outage_ui_check = (root / "scripts" / "outage_ui_check.ps1").read_text(encoding="utf-8")
        self.readme = (root / "README.md").read_text(encoding="utf-8")

    def test_api_health_check_has_timeout_and_no_cache(self):
        self.assertIn("export async function checkApiHealth", self.api)
        self.assertIn("AbortController", self.api)
        self.assertIn('cache: "no-store"', self.api)
        self.assertIn("globalThis.setTimeout", self.api)

    def test_user_views_keep_server_outage_banner(self):
        self.assertIn('const [serverStatus, setServerStatus] = useState("checking")', self.user_app)
        self.assertIn("function renderServerStatusBanner()", self.user_app)
        self.assertIn('serverStatus !== "offline"', self.user_app)
        self.assertIn("서버 연결이 끊겼습니다.", self.user_app)
        self.assertIn("{renderServerStatusBanner()}", self.user_app)
        self.assertIn("board-mode", self.user_app)
        self.assertIn("tablet-kiosk-mode", self.user_app)

    def test_quick_booking_keeps_success_confirmation_and_board_shortcut(self):
        self.assertIn("recentReservation", self.user_app)
        self.assertIn("reservation-success-card", self.user_app)
        self.assertIn("예약 완료", self.user_app)
        self.assertIn("회의실 보드 보기", self.user_app)
        self.assertIn("새 예약 입력", self.user_app)

    def test_quick_booking_shows_readiness_guidance_without_duplicate_fast_lane(self):
        self.assertNotIn("reservation-readiness-card", self.user_app)
        self.assertNotIn("readinessItems", self.user_app)
        self.assertNotIn("reservation-fast-lane", self.user_app)
        self.assertNotIn("30초 예약 루트", self.user_app)
        self.assertIn("quick-pick-button", self.user_app)
        self.assertIn("hasManualTimeChoice", self.user_app)
        self.assertIn("가능한 시간으로 자동 맞췄습니다.", self.user_app)
        self.assertIn("reservation-form-hint", self.user_app)
        self.assertIn("formHintMessage", self.user_app)
        self.assertIn("지난 시간은 예약할 수 없습니다.", self.user_app)
        self.assertIn("필수 정보만 입력하면 바로 예약됩니다.", self.user_app)
        self.assertIn("처음 누른 시간이 시작, 다음 누른 시간이 종료입니다.", self.user_app)
        self.assertIn("bookingSubmitLabel", self.user_app)
        self.assertIn("입력 ${missingFieldCount}개 남음", self.user_app)
        self.assertIn("selectedRoom.name} · ${selectedDateLabel", self.user_app)
        self.assertIn("selectedTimeSummary} · ${selectedDurationSummary", self.user_app)
        self.assertNotIn("selectedRoom?.name || \"회의실 선택\"} · {selectedTimeSummary", self.user_app)
        self.assertNotIn(".reservation-page-v2 .reservation-fast-lane", self.styles)
        self.assertNotIn(".reservation-readiness-card", self.styles)

    def test_room_status_uses_location_wording_for_floorplan_viewer(self):
        self.assertIn("회의실 위치 보기", self.user_app)
        self.assertIn("위치 정보 없음", self.user_app)
        self.assertIn("위치 정보 미지정", self.user_app)
        self.assertIn("aria-label={`${floorplanViewer.roomName} 회의실 위치`}", self.user_app)
        self.assertNotIn("도면 보기", self.user_app)

    def test_quick_booking_shows_selected_room_location_preview(self):
        self.assertIn("reservation-location-mini", self.user_app)
        self.assertIn("selectedRoomFloorplanUrl", self.user_app)
        self.assertIn("회의실 위치보기", self.user_app)
        self.assertIn("도면 팝업 열기", self.user_app)
        self.assertIn(".reservation-location-mini", self.styles)
        self.assertIn(".reservation-location-mini small", self.styles)
        self.assertIn("grid-template-columns: minmax(0, 1fr) minmax(180px, 230px) minmax(180px, 230px)", self.styles)
        self.assertIn("height: 72px", self.styles)
        self.assertIn("background: #ffffff", self.styles)
        self.assertIn("gap: 3px", self.styles)
        self.assertIn("line-height: 22px", self.styles)
        self.assertIn("line-height: 13px", self.styles)
        self.assertNotIn(".reservation-page-v2 .reservation-location-mini,\n.reservation-page-v2 .availability-card", self.styles)
        self.assertNotIn(".reservation-flat-mode .reservation-page-v2 .reservation-location-mini,\n.reservation-flat-mode .reservation-page-v2 .availability-card", self.styles)
        self.assertIn("font-size: 19px;", self.styles)
        self.assertNotIn("reservation-location-preview", self.user_app)
        self.assertNotIn("reservation-location-mini-thumb", self.user_app)
        self.assertNotIn("현재 사용 가능", self.user_app)
        self.assertNotIn("현재 사용 중", self.user_app)
        self.assertLess(
            self.user_app.index('className="selected-room-summary"'),
            self.user_app.index("reservation-location-mini"),
        )
        self.assertLess(
            self.user_app.index("selected-room-copy"),
            self.user_app.index("reservation-location-mini"),
        )
        self.assertLess(
            self.user_app.index("reservation-location-mini"),
            self.user_app.index("availability-card"),
        )
        self.assertLess(
            self.user_app.index("availability-card"),
            self.user_app.index('className="slot-section-head"'),
        )

    def test_quick_booking_auto_generates_optional_cancel_pin(self):
        self.assertIn("generateReservationPin", self.user_app)
        self.assertIn("auto_cancel_pin", self.user_app)
        self.assertIn("자동 취소 PIN", self.user_app)
        self.assertIn("비워두면 4자리 PIN을 자동 생성합니다.", self.user_app)
        self.assertIn("예약 취소는 입력한 PIN으로 가능합니다.", self.user_app)
        self.assertIn(".reservation-auto-pin", self.styles)

    def test_quick_booking_suggests_next_available_time_on_conflict(self):
        self.assertIn("suggestedSlot", self.user_app)
        self.assertIn("findNextAvailableSlot", self.user_app)
        self.assertIn("suggestNextAvailableSlot", self.user_app)
        self.assertIn("applySuggestedSlot", self.user_app)
        self.assertIn("reservation-suggestion-card", self.user_app)
        self.assertIn("추천 시간 적용", self.user_app)
        self.assertIn("아래 추천 시간", self.user_app)

    def test_tablet_board_never_shows_stale_data_as_available(self):
        self.assertIn("hasBoardData", self.user_app)
        self.assertIn("isBoardStale", self.user_app)
        self.assertIn("boardFreshnessState", self.user_app)
        self.assertIn("board-v2-freshness-strip", self.user_app)
        self.assertIn("board-v2-glance-rail", self.user_app)
        self.assertIn("회의실 보드 핵심 요약", self.user_app)
        self.assertIn("남은 예약", self.user_app)
        self.assertIn("정보 확인 필요", self.user_app)
        self.assertIn("확인 필요", self.user_app)
        self.assertIn("서버 연결 또는 갱신 상태를 확인해주세요.", self.user_app)
        self.assertIn("최신 정보 확인 필요", self.user_app)
        self.assertIn(".tablet-kiosk-mode .board-v2-freshness-strip", self.styles)
        self.assertIn(".tablet-kiosk-mode .board-v2-glance-rail", self.styles)
        self.assertNotIn("board-v2-door-summary", self.user_app)

    def test_admin_view_keeps_server_outage_banner(self):
        self.assertIn('const [serverStatus, setServerStatus] = useState("checking")', self.admin_app)
        self.assertIn("function renderServerStatusBanner()", self.admin_app)
        self.assertIn("admin-server-status-banner", self.admin_app)
        self.assertIn("서버 연결이 끊겼습니다.", self.admin_app)
        self.assertIn("{renderServerStatusBanner()}", self.admin_app)

    def test_admin_reservations_keep_operational_detail_panel(self):
        self.assertIn("adminReservationKeyword", self.admin_app)
        self.assertIn("adminReservationStatusFilter", self.admin_app)
        self.assertIn("filteredAdminReservations", self.admin_app)
        self.assertIn("예약자, 목적, IP, 예약 ID", self.admin_app)
        self.assertIn("전체 상태", self.admin_app)
        self.assertIn("expandedReservationId", self.admin_app)
        self.assertIn("상세 보기", self.admin_app)
        self.assertIn("예약 ID", self.admin_app)
        self.assertIn("예약자 입력값", self.admin_app)
        self.assertIn("생성 정보", self.admin_app)
        self.assertIn("취소 정보", self.admin_app)
        self.assertIn("admin-reservation-trace-summary", self.admin_app)
        self.assertIn("운영 추적 요약", self.admin_app)
        self.assertIn("추적 상태", self.admin_app)
        self.assertIn("예약 ID 기준", self.admin_app)
        self.assertIn("User-Agent", self.admin_app)
        self.assertIn("관련 운영 로그", self.admin_app)
        self.assertIn("로그에서 검색", self.admin_app)
        self.assertIn("loadLogsForReservation", self.admin_app)
        self.assertIn("reservationLogLoadingId", self.admin_app)
        self.assertIn("reservationId: options.reservationId", self.admin_app)
        self.assertIn("이 예약의 운영 로그를 서버에서 직접 확인하는 중입니다.", self.admin_app)
        self.assertIn("reservation_id", self.api)
        self.assertIn(".admin-reservation-trace-summary", self.styles)

    def test_admin_dashboard_keeps_one_minute_operation_check(self):
        self.assertIn("operationItems", self.admin_app)
        self.assertIn("urgentOperationItems", self.admin_app)
        self.assertIn("primaryOperationItem", self.admin_app)
        self.assertIn("admin-one-minute-brief", self.admin_app)
        self.assertIn("1 Minute Route", self.admin_app)
        self.assertIn("지금 먼저 처리할 항목", self.admin_app)
        self.assertIn("관리자 1분 빠른 이동", self.admin_app)
        self.assertIn("오늘 예약", self.admin_app)
        self.assertIn("운영 로그", self.admin_app)
        self.assertIn("admin-operation-panel", self.admin_app)
        self.assertIn("1분 운영 체크", self.admin_app)
        self.assertIn("수정이 필요한 회의실/도면/예약/로그를 바로 엽니다.", self.admin_app)
        self.assertIn("도면 미연결", self.admin_app)
        self.assertIn("비활성 회의실", self.admin_app)
        self.assertIn("취소 예약", self.admin_app)
        self.assertIn("예약 실패 로그", self.admin_app)
        self.assertIn("setRoomFloorplanFilter", self.admin_app)
        self.assertIn("setReservationLogActionFilter", self.admin_app)
        self.assertIn(".admin-one-minute-brief", self.styles)
        self.assertIn(".admin-one-minute-actions", self.styles)

    def test_admin_room_list_keeps_floorplan_status_filter(self):
        self.assertIn("roomFloorplanFilter", self.admin_app)
        self.assertIn("missingFloorplans", self.admin_app)
        self.assertIn("전체 도면", self.admin_app)
        self.assertIn("도면 연결", self.admin_app)
        self.assertIn("도면 미연결", self.admin_app)
        self.assertIn("room-nav-floorplan", self.admin_app)

    def test_outage_banner_has_board_tablet_and_admin_styles(self):
        self.assertIn(".server-status-banner", self.styles)
        self.assertIn(".admin-server-status-banner", self.styles)
        self.assertIn(".tablet-kiosk-mode .server-status-banner", self.styles)
        self.assertIn(".board-mode .server-status-banner", self.styles)

    def test_release_check_runs_quality_gate_and_runtime_smoke_test(self):
        self.assertIn("quality_gate.ps1", self.release_check)
        self.assertIn("smoke_test.ps1", self.release_check)
        self.assertIn("Assert-Endpoint", self.release_check)
        self.assertIn("SkipSmoke", self.release_check)
        self.assertIn("Release check passed.", self.release_check)
        self.assertIn("outage_ui_check.ps1", self.release_check)
        self.assertIn("Runtime outage UI test", self.release_check)
        self.assertIn("Start outage UI frontend", self.outage_ui_check)
        self.assertIn("Find-NpmCommand", self.outage_ui_check)
        self.assertIn("EnvironmentVariables", self.outage_ui_check)
        self.assertIn("User outage banner", self.outage_ui_check)
        self.assertIn("Admin outage banner", self.outage_ui_check)
        self.assertIn("run dev -- --host 127.0.0.1", self.outage_ui_check)
        self.assertIn("서버 연결이 끊겼습니다.", self.outage_ui_check)
        self.assertIn("scripts\\release_check.ps1", self.readme)
        self.assertIn("사용자/관리자 서버 장애 배너 런타임 확인", self.readme)
        self.assertIn("scripts\\outage_ui_check.ps1", self.readme)
        self.assertIn("최종 배포 확인으로는 부족합니다.", self.readme)
        self.assertIn("Direct reservation log lookup", self.smoke_test)
        self.assertIn("Reservation persists in user list", self.smoke_test)
        self.assertIn("Cancellation persists in user list and board", self.smoke_test)
        self.assertIn("Created reservation did not persist in the user reservation list", self.smoke_test)
        self.assertIn("Room board still includes the cancelled reservation", self.smoke_test)
        self.assertIn("Conflict rejection", self.smoke_test)
        self.assertIn("Runtime conflict smoke", self.smoke_test)
        self.assertIn("Overlapping reservation was not rejected", self.smoke_test)
        self.assertIn("ConflictErrorText", self.smoke_test)
        self.assertIn("Failed conflict log did not keep conflict detail", self.smoke_test)
        self.assertIn("ConvertTo-SmokeArray", self.smoke_test)
        self.assertIn("reservation_id=${CreatedReservationId}", self.smoke_test)
        self.assertIn("action=created", self.smoke_test)
        self.assertIn("생성 예약의 사용자 예약 목록 유지 확인", self.readme)
        self.assertIn("취소 예약의 사용자 목록/회의실 보드 반영 확인", self.readme)
        self.assertIn("중복 예약 거절 확인", self.readme)
        self.assertIn("중복 예약 실패 이력 확인", self.readme)


if __name__ == "__main__":
    unittest.main()
