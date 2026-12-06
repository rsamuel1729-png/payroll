USE erppayroll;

-- Stage 3: split half-day leave, punch-derived Absent-half, and single-sided
-- permission records where the source data identifies the correct half.
-- Keep attendanceStatus; this script only fills still-NULL split columns.
START TRANSACTION;

-- Half-day-FN/AN is mapped only when exactly one approved half-day request
-- matches the employee, company, date, and the half encoded by the status.
-- Under the agreed convention, FN means leave in the forenoon; AN means leave
-- in the afternoon. The leave type name is taken from leave_types.
UPDATE attendance a
SET
  forenoonStatus = CASE
    WHEN a.attendanceStatus = 'Half-day-FN' THEN CONCAT(
      'Leave - ',
      (
        SELECT COALESCE(NULLIF(lt.name, ''), NULLIF(lt.leaveTypeName, ''), 'Leave')
        FROM leave_requests lr
        LEFT JOIN leave_types lt ON lt.leaveTypeId = lr.leaveTypeId
        WHERE lr.staffId = a.staffId
          AND lr.companyId = a.companyId
          AND lr.status = 'Approved'
          AND lr.deletedAt IS NULL
          AND lr.leaveCategory = 'Half Day'
          AND lr.halfDayType = 'First Half'
          AND a.attendanceDate BETWEEN lr.startDate AND lr.endDate
        ORDER BY lr.leaveRequestId DESC
        LIMIT 1
      )
    )
    WHEN a.attendanceStatus = 'Half-day-AN' THEN 'Present'
    ELSE a.forenoonStatus
  END,
  afternoonStatus = CASE
    WHEN a.attendanceStatus = 'Half-day-FN' THEN 'Present'
    WHEN a.attendanceStatus = 'Half-day-AN' THEN CONCAT(
      'Leave - ',
      (
        SELECT COALESCE(NULLIF(lt.name, ''), NULLIF(lt.leaveTypeName, ''), 'Leave')
        FROM leave_requests lr
        LEFT JOIN leave_types lt ON lt.leaveTypeId = lr.leaveTypeId
        WHERE lr.staffId = a.staffId
          AND lr.companyId = a.companyId
          AND lr.status = 'Approved'
          AND lr.deletedAt IS NULL
          AND lr.leaveCategory = 'Half Day'
          AND lr.halfDayType = 'Second Half'
          AND a.attendanceDate BETWEEN lr.startDate AND lr.endDate
        ORDER BY lr.leaveRequestId DESC
        LIMIT 1
      )
    )
    ELSE a.afternoonStatus
  END
WHERE a.deletedAt IS NULL
  AND a.forenoonStatus IS NULL
  AND a.afternoonStatus IS NULL
  AND a.attendanceStatus IN ('Half-day-FN', 'Half-day-AN')
  AND (
    SELECT COUNT(*)
    FROM leave_requests lr
    WHERE lr.staffId = a.staffId
      AND lr.companyId = a.companyId
      AND lr.status = 'Approved'
      AND lr.deletedAt IS NULL
      AND lr.leaveCategory = 'Half Day'
      AND lr.halfDayType = CASE
        WHEN a.attendanceStatus = 'Half-day-FN' THEN 'First Half'
        ELSE 'Second Half'
      END
      AND a.attendanceDate BETWEEN lr.startDate AND lr.endDate
  ) = 1;

-- Absent-half: infer the worked half from the punch span relative to the
-- scheduled shift midpoint. Handles shifts that cross midnight. Rows whose
-- punch span crosses the midpoint remain NULL for review.
UPDATE attendance a
JOIN (
  SELECT
    s.attendanceId,
    TIMESTAMPADD(
      SECOND,
      FLOOR(TIMESTAMPDIFF(SECOND, s.shiftStart, s.shiftEnd) / 2),
      s.shiftStart
    ) AS shiftMidpoint
  FROM (
    SELECT
      attendanceId,
      TIMESTAMP(attendanceDate, scheduledStartTime) AS shiftStart,
      CASE
        WHEN scheduledEndTime <= scheduledStartTime
          THEN TIMESTAMPADD(DAY, 1, TIMESTAMP(attendanceDate, scheduledEndTime))
        ELSE TIMESTAMP(attendanceDate, scheduledEndTime)
      END AS shiftEnd
    FROM attendance
    WHERE deletedAt IS NULL
      AND attendanceStatus = 'Absent-half'
      AND scheduledStartTime IS NOT NULL
      AND scheduledEndTime IS NOT NULL
      AND firstCheckIn IS NOT NULL
      AND lastCheckOut IS NOT NULL
  ) s
) m ON m.attendanceId = a.attendanceId
SET
  forenoonStatus = CASE
    WHEN a.lastCheckOut <= m.shiftMidpoint THEN 'Present'
    WHEN a.firstCheckIn >= m.shiftMidpoint THEN 'Absent'
    ELSE a.forenoonStatus
  END,
  afternoonStatus = CASE
    WHEN a.lastCheckOut <= m.shiftMidpoint THEN 'Absent'
    WHEN a.firstCheckIn >= m.shiftMidpoint THEN 'Present'
    ELSE a.afternoonStatus
  END
WHERE a.deletedAt IS NULL
  AND a.forenoonStatus IS NULL
  AND a.afternoonStatus IS NULL
  AND a.attendanceStatus = 'Absent-half'
  AND (a.lastCheckOut <= m.shiftMidpoint OR a.firstCheckIn >= m.shiftMidpoint);

-- Permission: put the saved Permission-N value in the half indicated by the
-- attendance late/early-exit flags, and Present in the other half. If both or
-- neither flag is set, leave the row NULL for review instead of guessing.
UPDATE attendance
SET
  forenoonStatus = CASE
    WHEN isLate = 1 AND isEarlyExit = 0 THEN attendanceStatus
    WHEN isLate = 0 AND isEarlyExit = 1 THEN 'Present'
    ELSE forenoonStatus
  END,
  afternoonStatus = CASE
    WHEN isLate = 1 AND isEarlyExit = 0 THEN 'Present'
    WHEN isLate = 0 AND isEarlyExit = 1 THEN attendanceStatus
    ELSE afternoonStatus
  END
WHERE deletedAt IS NULL
  AND forenoonStatus IS NULL
  AND afternoonStatus IS NULL
  AND attendanceStatus LIKE 'Permission-%'
  AND ((isLate = 1 AND isEarlyExit = 0) OR (isLate = 0 AND isEarlyExit = 1));

COMMIT;

-- Show any rows still requiring a decision/source record before cutover.
SELECT
  attendanceId,
  staffId,
  companyId,
  attendanceDate,
  attendanceStatus,
  forenoonStatus,
  afternoonStatus,
  workingHours,
  scheduledStartTime,
  scheduledEndTime,
  firstCheckIn,
  lastCheckOut,
  isLate,
  isEarlyExit,
  remarks
FROM attendance
WHERE deletedAt IS NULL
  AND (forenoonStatus IS NULL OR afternoonStatus IS NULL)
ORDER BY attendanceDate, staffId, attendanceId;
