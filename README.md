# DeepReservation

사내 회의실 예약과 회의실 앞 보드를 위한 MVP입니다. 목표는 처음 쓰는 사용자가 30초 안에 회의실을 예약하고, 회의실 앞 태블릿에서는 현재 사용 가능 여부와 다음 예약을 바로 확인하며, 관리자는 회의실/도면/예약/운영 로그를 빠르게 확인하는 것입니다.

## 구성

- Frontend: React + Vite
- Backend: FastAPI + SQLAlchemy
- Database: SQLite, 기본 파일 `backend/deep_reservation.db`
- Static files: `backend/static/floorplans`

```text
DeepReservation/
  backend/
    app/
      application/
      domain/
      infrastructure/
      presentation/
    tests/
    requirements.txt
  frontend/
    src/
    package.json
  scripts/
    dev_start.ps1
    dev_stop.ps1
    smoke_test.ps1
    quality_gate.ps1
    release_check.ps1
    backup.ps1
```

## 주요 화면

- 사용자 예약: 회의실, 날짜, 시간, 예약자 정보를 입력해 빠르게 예약합니다.
- 취소 PIN은 선택사항입니다. 비워두면 예약 완료 시 4자리 PIN이 자동 생성되어 표시됩니다.
- 예약 캘린더: 전체 회의실의 예약 흐름을 확인하고 예약 상세로 진입합니다.
- 회의실 보드: 회의실 앞 태블릿용 화면입니다. 현재 상태, 다음 예약, 오늘 남은 예약을 표시합니다.
- 회의실 현황: 전체 회의실의 현재/다음/남은 예약을 한눈에 확인합니다.
- 관리자 콘솔: 회의실, 도면, 예약 목록, 예약 상세, 운영 로그를 관리합니다.

## 빠른 실행

Windows PowerShell 기준입니다.

```powershell
scripts\dev_start.ps1
```

실행 후 접속 주소:

- 사용자 화면: `http://127.0.0.1:5174`
- 관리자 화면: `http://127.0.0.1:5174/admin`
- Backend API: `http://127.0.0.1:8000/api/v1`

개발 서버를 중지하려면:

```powershell
scripts\dev_stop.ps1
```

스크립트는 `.runtime/dev-servers.json`에 PID를 저장하고, 로그는 `.runtime/logs`에 남깁니다.

## 수동 실행

Backend:

```powershell
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd frontend
npm install
npm.cmd run dev -- --host 127.0.0.1 --port 5174
```

## 릴리스 체크

배포 전 최종 확인은 아래 명령을 기준으로 합니다. 내부적으로 품질 게이트를 먼저 실행하고, 실행 중인 서버를 대상으로 런타임 스모크 테스트까지 이어서 확인합니다.

```powershell
scripts\dev_start.ps1
scripts\release_check.ps1
```

릴리스 체크가 확인하는 항목:

- PowerShell 스크립트 문법
- Backend compile
- Backend unit tests
- Frontend production build
- 예약 충돌 차단
- 데이터베이스 세션 재시작 후 예약 유지
- 서버 장애 배너 회귀 방지
- 사용자/관리자 서버 장애 배너 런타임 확인
- 브라우저 사용자 예약 E2E
- 실제 예약 생성
- 회의실 보드 반영
- 예약 취소
- 관리자 예약 목록의 생성/취소 IP 확인
- 관리자 운영 로그의 예약 시간, 예약자 입력값, IP, User-Agent 확인
- 백업 파일의 임시 복구 검증

서버를 켜지 않고 빌드/테스트만 확인해야 하는 경우에만 아래 옵션을 사용할 수 있습니다.

```powershell
scripts\release_check.ps1 -SkipSmoke
```

`-SkipSmoke`는 실제 예약 생성/취소 흐름을 검증하지 않으므로 최종 배포 확인으로는 부족합니다.

## 품질 게이트

배포 전에는 아래 명령을 통과시킵니다.

```powershell
scripts\quality_gate.ps1
```

품질 게이트가 확인하는 항목:

- PowerShell 스크립트 문법
- Backend compile
- Backend unit tests
- Frontend production build
- 예약 충돌 차단
- 취소된 예약 시간 재사용
- 데이터베이스 세션 재시작 후 예약 유지
- 예약 생성/취소 IP와 User-Agent 로그 보존
- 관리자 예약 조회/취소 이력
- 서버 장애 배너 회귀 방지
- 예약 성공 확인 카드 회귀 방지
- 관리자 예약 상세/필터/로그 패널 회귀 방지

## 런타임 스모크 테스트

개발 서버가 실행 중일 때 실제 예약 흐름을 빠르게 확인합니다.

```powershell
scripts\dev_start.ps1
scripts\smoke_test.ps1
```

스모크 테스트가 확인하는 항목:

- Backend health
- Frontend health
- 활성 회의실 조회
- 비어 있는 30분 슬롯 탐색
- 예약 생성
- 생성 예약의 사용자 예약 목록 유지 확인
- 중복 예약 거절 확인
- 회의실 보드 반영
- 예약 취소
- 취소 예약의 사용자 목록/회의실 보드 반영 확인
- 관리자 예약 목록에서 취소 상태 확인
- 관리자 예약 목록의 생성 IP와 취소 IP 확인
- 관리자 운영 로그의 생성/취소 이력 확인
- 관리자 운영 로그의 중복 예약 실패 이력 확인
- 운영 로그의 예약 시간, 예약자 입력값, IP, User-Agent 확인
- 예약 ID 기준 운영 로그 직접 조회
- action 기준 생성/취소 로그 필터 확인

기본 테스트 날짜는 `2099-12-28`이며, 테스트 예약은 성공 후 자동 취소됩니다.

옵션 예시:

```powershell
scripts\smoke_test.ps1 -Date "2099-12-29" -RoomId 1
```

## 브라우저 E2E

사용자 예약 화면을 실제 브라우저에서 열고 클릭/입력/등록/캘린더/회의실 보드 반영까지 확인합니다.

```powershell
scripts\e2e_user_booking.ps1
```

테스트 예약은 확인 후 자동 취소됩니다.

## 운영 로그

운영 추적 대상:

- 예약 시간
- 예약자 이름
- 팀명
- 목적
- 생성 IP
- 취소 IP
- User-Agent
- 생성/취소/실패/관리자 취소 이력

관리자 화면의 `예약` 메뉴에서 예약을 펼치면 해당 예약의 입력값, IP, 취소 정보, 관련 운영 로그를 한 번에 확인할 수 있습니다.
예약 상세를 열 때 해당 예약 ID의 운영 로그를 서버에서 직접 조회하므로, 최근 로그 목록에서 밀린 이력도 예약 상세에서 확인할 수 있습니다.

## 도면 관리

- 도면 업로드는 관리자 화면의 `도면` 메뉴에서 합니다.
- 회의실 등록/수정 시 도면 선택은 필수가 아닙니다.
- 회의실에 도면을 연결하면 회의실 현황에서 `도면 보기`로 확인할 수 있습니다.
- 도면 파일과 manifest는 `backend/static/floorplans`에 저장됩니다.

## 백업

운영 시 최소 백업 대상:

- `backend/deep_reservation.db`
- `backend/static/floorplans`

기본 백업:

```powershell
scripts\backup.ps1
```

기본 출력 위치는 `.backup\yyyyMMdd-HHmmss`입니다. 백업 폴더에는 `deep_reservation.db`, `floorplans`, `backup-manifest.json`이 생성됩니다.

원하는 위치에 백업하려면:

```powershell
scripts\backup.ps1 -OutputRoot "D:\DeepReservationBackup"
```

백업이 실제로 복구 가능한지 임시 디렉터리에 복원해 검증하려면:

```powershell
scripts\restore_check.ps1
```

검증 대상:

- `deep_reservation.db` SQLite integrity check
- `rooms` 테이블 조회 가능 여부
- 도면 파일 복사 여부

## 태블릿 운영

회의실별 고정 URL 형식:

```text
http://127.0.0.1:5174/?tab=tablet&room={roomId}&date=yyyy-MM-dd
```

관리자 회의실 상세에서 URL을 복사하거나, 아래 스크립트로 Chrome/Edge 키오스크 모드를 실행할 수 있습니다.

```powershell
scripts\open_tablet_kiosk.ps1 -RoomId 1
```

회의실 보드는 마지막 갱신 시간과 서버 장애 상태를 표시합니다. 서버 연결이 끊기면 사용 가능으로 오해하지 않도록 `정보 확인 필요` 상태로 전환됩니다.

## 장애 확인

서버가 꺼졌거나 API에 접근하지 못하면 사용자/관리자 화면에 서버 장애 배너가 표시됩니다.

확인 순서:

1. `http://127.0.0.1:8000/` 응답 확인
2. `http://127.0.0.1:5174` 응답 확인
3. `.runtime/logs/backend.err.log` 확인
4. `.runtime/logs/frontend.err.log` 확인
5. `scripts\quality_gate.ps1` 실행
6. `scripts\smoke_test.ps1` 실행
7. `scripts\outage_ui_check.ps1` 실행

## 현재 인증 상태

현재 단계에서는 사내 계정 연동과 관리자 인증을 의도적으로 제외했습니다. 관리자 API의 PIN 검증도 MVP 단계에서는 비활성화되어 있습니다. 실제 사내 배포 전에는 관리자 화면 접근 제한 또는 내부망 접근 제한을 추가해야 합니다.
