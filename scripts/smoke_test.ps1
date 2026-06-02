param(
  [string]$ApiBase = "http://127.0.0.1:8000/api/v1",
  [string]$FrontendBase = "http://127.0.0.1:5174",
  [int]$RoomId = 0,
  [string]$Date = "2099-12-28"
)

$ErrorActionPreference = "Stop"

$ApiBase = $ApiBase.TrimEnd("/")
$FrontendBase = $FrontendBase.TrimEnd("/")
$BackendRoot = $ApiBase -replace "/api/v1$", ""
$Pin = "9090"
$CreatedReservationId = $null
$Cancelled = $false

function Invoke-SmokeJson {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Uri,
    [string]$Method = "GET",
    [object]$Body = $null
  )

  $Parameters = @{
    Uri = $Uri
    Method = $Method
    TimeoutSec = 8
  }

  if ($null -ne $Body) {
    $Parameters.ContentType = "application/json"
    $Parameters.Body = ($Body | ConvertTo-Json -Depth 6)
  }

  return Invoke-RestMethod @Parameters
}

function Assert-Smoke {
  param(
    [Parameter(Mandatory = $true)]
    [bool]$Condition,
    [Parameter(Mandatory = $true)]
    [string]$Message
  )

  if (-not $Condition) {
    throw $Message
  }
}

function Get-SmokeFirstValue {
  param(
    [object]$Value
  )

  $Values = @($Value)
  if ($Values.Count -eq 0) {
    return $null
  }

  return $Values[0]
}

function ConvertTo-SmokeArray {
  param(
    [object]$Value
  )

  if ($null -eq $Value) {
    return @()
  }

  if ($Value -is [array]) {
    return $Value
  }

  return @($Value)
}

function Test-ReservationOverlap {
  param(
    [Parameter(Mandatory = $true)]
    [datetime]$CandidateStart,
    [Parameter(Mandatory = $true)]
    [datetime]$CandidateEnd,
    [Parameter(Mandatory = $true)]
    [array]$Reservations
  )

  foreach ($Reservation in $Reservations) {
    if ($null -eq $Reservation -or -not $Reservation.start_at -or -not $Reservation.end_at) {
      continue
    }

    if ($Reservation.cancelled_at) {
      continue
    }

    $Start = [datetime]$Reservation.start_at
    $End = [datetime]$Reservation.end_at
    if ($CandidateStart -lt $End -and $CandidateEnd -gt $Start) {
      return $true
    }
  }

  return $false
}

try {
  Write-Host "==> Backend health"
  $Health = Invoke-SmokeJson -Uri "$BackendRoot/"
  Assert-Smoke ($Health.status -eq "ok") "Backend health check failed."

  Write-Host "==> Frontend health"
  $Frontend = Invoke-WebRequest -Uri $FrontendBase -UseBasicParsing -TimeoutSec 8
  Assert-Smoke ($Frontend.StatusCode -ge 200 -and $Frontend.StatusCode -lt 500) "Frontend health check failed."

  Write-Host "==> Room list"
  $Rooms = @(Invoke-SmokeJson -Uri "$ApiBase/rooms")
  $RoomCandidates = if ($RoomId -gt 0) {
    @($Rooms | Where-Object { $_.id -eq $RoomId })
  }
  else {
    @($Rooms | Where-Object { $_.is_active })
  }
  $Room = $RoomCandidates[0]
  Assert-Smoke ($null -ne $Room) "No active room is available for smoke test."
  $SelectedRoomId = [int](Get-SmokeFirstValue -Value $Room.id)

  Write-Host "==> Find available smoke-test slot"
  $Reservations = @(Invoke-SmokeJson -Uri "$ApiBase/reservations?room_id=${SelectedRoomId}&date=$Date")
  $SlotStart = $null
  $SlotEnd = $null
  for ($Minutes = 8 * 60; $Minutes + 30 -le 22 * 60; $Minutes += 30) {
    $CandidateStart = [datetime]::ParseExact(
      "$Date $([math]::Floor($Minutes / 60).ToString('00')):$((($Minutes % 60)).ToString('00'))",
      "yyyy-MM-dd HH:mm",
      [Globalization.CultureInfo]::InvariantCulture
    )
    $CandidateEnd = $CandidateStart.AddMinutes(30)
    if (-not (Test-ReservationOverlap -CandidateStart $CandidateStart -CandidateEnd $CandidateEnd -Reservations $Reservations)) {
      $SlotStart = $CandidateStart
      $SlotEnd = $CandidateEnd
      break
    }
  }
  Assert-Smoke ($null -ne $SlotStart) "No available 30-minute slot found on $Date."

  Write-Host "==> Create reservation"
  $CreateBody = @{
    room_id = $SelectedRoomId
    reserver_name = "Smoke Test"
    team_name = "QA"
    purpose = "Runtime smoke test"
    start_at = $SlotStart.ToString("yyyy-MM-ddTHH:mm:ss")
    end_at = $SlotEnd.ToString("yyyy-MM-ddTHH:mm:ss")
    pin = $Pin
  }
  $Created = Invoke-SmokeJson -Uri "$ApiBase/reservations" -Method "POST" -Body $CreateBody
  $CreatedReservationId = $Created.id
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($CreatedReservationId)) "Reservation creation did not return an id."

  Write-Host "==> Reservation persists in user list"
  $UserReservationsAfterCreate = ConvertTo-SmokeArray -Value (Invoke-SmokeJson -Uri "$ApiBase/reservations?room_id=${SelectedRoomId}&date=$Date")
  $UserReservationAfterCreate = $UserReservationsAfterCreate | Where-Object { $_.id -eq $CreatedReservationId } | Select-Object -First 1
  Assert-Smoke ($null -ne $UserReservationAfterCreate) "Created reservation did not persist in the user reservation list."
  Assert-Smoke ($UserReservationAfterCreate.room_id -eq $SelectedRoomId) "Created reservation persisted with a different room_id."
  Assert-Smoke ($UserReservationAfterCreate.purpose -eq $CreateBody.purpose) "Created reservation persisted with a different purpose."
  Assert-Smoke ($null -eq $UserReservationAfterCreate.cancelled_at) "Created reservation was already cancelled in the user reservation list."

  Write-Host "==> Conflict rejection"
  $ConflictBody = $CreateBody.Clone()
  $ConflictBody.purpose = "Runtime conflict smoke"
  $ConflictRejected = $false
  $ConflictStatus = $null
  $ConflictDetail = ""
  $ConflictErrorText = ""
  try {
    Invoke-SmokeJson -Uri "$ApiBase/reservations" -Method "POST" -Body $ConflictBody | Out-Null
  }
  catch {
    if ($_.Exception.Response) {
      $ConflictStatus = [int]$_.Exception.Response.StatusCode
      try {
        $Reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
        $ConflictDetail = $Reader.ReadToEnd()
      }
      catch {
        $ConflictDetail = $_.Exception.Message
      }
    }
    else {
      $ConflictDetail = $_.Exception.Message
    }
    $ConflictErrorText = @($_.Exception.Message, $_.ErrorDetails.Message, $ConflictDetail) -join " "
    $ConflictRejected = $ConflictErrorText -match "time slot conflict"
  }
  Assert-Smoke $ConflictRejected "Overlapping reservation was not rejected with a time slot conflict."

  Write-Host "==> Board reflects reservation"
  $Board = Invoke-SmokeJson -Uri "$ApiBase/boards/rooms/${SelectedRoomId}?date=$Date"
  $BoardIds = @($Board.today_reservations | ForEach-Object { $_.id })
  Assert-Smoke ($BoardIds -contains $CreatedReservationId) "Room board does not include the created reservation."

  Write-Host "==> Cancel reservation"
  $CancelledReservation = Invoke-SmokeJson -Uri "$ApiBase/reservations/$CreatedReservationId" -Method "DELETE" -Body @{ pin = $Pin }
  $Cancelled = $true
  Assert-Smoke ($null -ne $CancelledReservation.cancelled_at) "Reservation cancellation did not return cancelled_at."

  Write-Host "==> Cancellation persists in user list and board"
  $UserReservationsAfterCancel = ConvertTo-SmokeArray -Value (Invoke-SmokeJson -Uri "$ApiBase/reservations?room_id=${SelectedRoomId}&date=$Date")
  $UserReservationAfterCancel = $UserReservationsAfterCancel | Where-Object { $_.id -eq $CreatedReservationId } | Select-Object -First 1
  Assert-Smoke ($null -ne $UserReservationAfterCancel) "Cancelled reservation disappeared from the user reservation list."
  Assert-Smoke ($null -ne $UserReservationAfterCancel.cancelled_at) "Cancelled reservation did not persist cancellation state in the user reservation list."
  $BoardAfterCancel = Invoke-SmokeJson -Uri "$ApiBase/boards/rooms/${SelectedRoomId}?date=$Date"
  $BoardIdsAfterCancel = @($BoardAfterCancel.today_reservations | ForEach-Object { $_.id })
  Assert-Smoke ($BoardIdsAfterCancel -notcontains $CreatedReservationId) "Room board still includes the cancelled reservation."

  Write-Host "==> Admin reservation state"
  $AdminReservations = @(Invoke-SmokeJson -Uri "$ApiBase/admin/reservations?date=$Date&room_id=${SelectedRoomId}&include_cancelled=true")
  $AdminReservation = $AdminReservations | Where-Object { $_.id -eq $CreatedReservationId } | Select-Object -First 1
  Assert-Smoke ($null -ne $AdminReservation) "Admin reservations did not include the smoke-test reservation."
  Assert-Smoke ($null -ne $AdminReservation.cancelled_at) "Admin reservations did not show cancellation."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($AdminReservation.created_ip)) "Admin reservations did not keep created_ip."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($AdminReservation.cancelled_ip)) "Admin reservations did not keep cancelled_ip."

  Write-Host "==> Admin operation logs"
  $Logs = ConvertTo-SmokeArray -Value (Invoke-SmokeJson -Uri "$ApiBase/admin/reservation-logs?limit=200")
  $RelatedLogs = @($Logs | Where-Object { $_.reservation_id -eq $CreatedReservationId })
  $CreatedLogs = @($RelatedLogs | Where-Object { $_.action -eq "created" })
  $CancelledLogs = @($RelatedLogs | Where-Object { $_.action -eq "cancelled" })
  $FailedConflictLogs = @($Logs | Where-Object {
    $_.action -eq "create_failed" -and
    $_.room_id -eq $SelectedRoomId -and
    $_.purpose -eq $ConflictBody.purpose -and
    $_.start_at -eq $ConflictBody.start_at -and
    $_.end_at -eq $ConflictBody.end_at
  })
  $CreatedLog = if ($CreatedLogs.Count -gt 0) { $CreatedLogs[0] } else { $null }
  $CancelledLog = if ($CancelledLogs.Count -gt 0) { $CancelledLogs[0] } else { $null }
  $FailedConflictLog = if ($FailedConflictLogs.Count -gt 0) { $FailedConflictLogs[0] } else { $null }

  Assert-Smoke ($null -ne $CreatedLog) "Admin operation logs did not include reservation creation."
  Assert-Smoke ($null -ne $CancelledLog) "Admin operation logs did not include reservation cancellation."
  Assert-Smoke ($null -ne $FailedConflictLog) "Admin operation logs did not include rejected conflict creation."
  $CreatedLogRoomId = [int](Get-SmokeFirstValue -Value $CreatedLog.room_id)
  $CancelledLogRoomId = [int](Get-SmokeFirstValue -Value $CancelledLog.room_id)
  $CreatedLogReserverName = [string](Get-SmokeFirstValue -Value $CreatedLog.reserver_name)
  $CreatedLogTeamName = [string](Get-SmokeFirstValue -Value $CreatedLog.team_name)
  $CreatedLogPurpose = [string](Get-SmokeFirstValue -Value $CreatedLog.purpose)
  $CreatedLogClientIp = [string](Get-SmokeFirstValue -Value $CreatedLog.client_ip)
  $CancelledLogClientIp = [string](Get-SmokeFirstValue -Value $CancelledLog.client_ip)
  $CreatedLogUserAgent = [string](Get-SmokeFirstValue -Value $CreatedLog.user_agent)
  $CancelledLogUserAgent = [string](Get-SmokeFirstValue -Value $CancelledLog.user_agent)
  $FailedConflictClientIp = [string](Get-SmokeFirstValue -Value $FailedConflictLog.client_ip)
  $FailedConflictUserAgent = [string](Get-SmokeFirstValue -Value $FailedConflictLog.user_agent)
  $FailedConflictDetail = [string](Get-SmokeFirstValue -Value $FailedConflictLog.detail)
  $CreatedLogStartAt = Get-SmokeFirstValue -Value $CreatedLog.start_at
  $CreatedLogEndAt = Get-SmokeFirstValue -Value $CreatedLog.end_at
  $CancelledLogStartAt = Get-SmokeFirstValue -Value $CancelledLog.start_at
  $CancelledLogEndAt = Get-SmokeFirstValue -Value $CancelledLog.end_at
  $FailedConflictStartAt = Get-SmokeFirstValue -Value $FailedConflictLog.start_at
  $FailedConflictEndAt = Get-SmokeFirstValue -Value $FailedConflictLog.end_at

  Assert-Smoke ($CreatedLogRoomId -eq $SelectedRoomId) "Created log has a different room_id."
  Assert-Smoke ($CancelledLogRoomId -eq $SelectedRoomId) "Cancelled log has a different room_id."
  Assert-Smoke ($CreatedLogReserverName -eq $CreateBody.reserver_name) "Created log did not keep reserver_name."
  Assert-Smoke ($CreatedLogTeamName -eq $CreateBody.team_name) "Created log did not keep team_name."
  Assert-Smoke ($CreatedLogPurpose -eq $CreateBody.purpose) "Created log did not keep purpose."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($CreatedLogClientIp)) "Created log did not keep client_ip."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($CancelledLogClientIp)) "Cancelled log did not keep client_ip."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($CreatedLogUserAgent)) "Created log did not keep user_agent."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($CancelledLogUserAgent)) "Cancelled log did not keep user_agent."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($FailedConflictClientIp)) "Failed conflict log did not keep client_ip."
  Assert-Smoke (-not [string]::IsNullOrWhiteSpace($FailedConflictUserAgent)) "Failed conflict log did not keep user_agent."
  Assert-Smoke ($FailedConflictDetail -match "time slot conflict") "Failed conflict log did not keep conflict detail."
  Assert-Smoke ($null -ne $CreatedLogStartAt -and $null -ne $CreatedLogEndAt) "Created log did not keep reservation time."
  Assert-Smoke ($null -ne $CancelledLogStartAt -and $null -ne $CancelledLogEndAt) "Cancelled log did not keep reservation time."
  Assert-Smoke ($null -ne $FailedConflictStartAt -and $null -ne $FailedConflictEndAt) "Failed conflict log did not keep reservation time."

  Write-Host "==> Direct reservation log lookup"
  $DirectLogs = ConvertTo-SmokeArray -Value (Invoke-SmokeJson -Uri "$ApiBase/admin/reservation-logs?limit=200&reservation_id=${CreatedReservationId}")
  Assert-Smoke (@($DirectLogs).Count -ge 2) "Direct reservation log lookup did not return both created and cancelled logs."
  Assert-Smoke (@($DirectLogs | Where-Object { $_.reservation_id -ne $CreatedReservationId }).Count -eq 0) "Direct reservation log lookup returned unrelated reservations."
  $DirectCreatedLogs = @($DirectLogs | Where-Object { $_.action -eq "created" })
  $DirectCancelledLogs = @($DirectLogs | Where-Object { $_.action -eq "cancelled" })
  Assert-Smoke (@($DirectCreatedLogs).Count -ge 1) "Direct reservation log lookup did not include created action."
  Assert-Smoke (@($DirectCancelledLogs).Count -ge 1) "Direct reservation log lookup did not include cancelled action."

  $DirectCreatedOnly = ConvertTo-SmokeArray -Value (Invoke-SmokeJson -Uri "$ApiBase/admin/reservation-logs?limit=200&reservation_id=${CreatedReservationId}&action=created")
  Assert-Smoke (@($DirectCreatedOnly).Count -ge 1) "Direct action log lookup did not include created action."
  Assert-Smoke (@($DirectCreatedOnly | Where-Object { $_.action -ne "created" -or $_.reservation_id -ne $CreatedReservationId }).Count -eq 0) "Direct action log lookup returned unrelated logs."

  Write-Host "Smoke test passed."
  Write-Host "Room: $($Room.name)"
  Write-Host "Reservation: $CreatedReservationId"
  Write-Host "Slot: $($SlotStart.ToString('yyyy-MM-dd HH:mm')) - $($SlotEnd.ToString('HH:mm'))"
}
finally {
  if ($CreatedReservationId -and -not $Cancelled) {
    try {
      Invoke-SmokeJson -Uri "$ApiBase/reservations/$CreatedReservationId" -Method "DELETE" -Body @{ pin = $Pin } | Out-Null
      Write-Warning "Cleaned up smoke-test reservation after failure: $CreatedReservationId"
    }
    catch {
      Write-Warning "Failed to clean up smoke-test reservation: $CreatedReservationId"
    }
  }
}
