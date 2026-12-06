USE erppayroll;

-- Stage 2: backfill only statuses that unambiguously apply to the full day.
-- This is safe to rerun: it only fills rows whose two split columns are NULL.
-- Half-day-FN/AN, Absent-half, and Permission-* are intentionally left for
-- punch/shift/approved-leave review in the next step.
START TRANSACTION;

UPDATE attendance
SET
  forenoonStatus = CASE
    WHEN attendanceStatus = 'Present' THEN 'Present'
    WHEN attendanceStatus IN ('Absent', 'Absent-full') THEN 'Absent'
    WHEN attendanceStatus IN ('Holiday', 'Week Off') THEN attendanceStatus
    WHEN attendanceStatus LIKE 'Leave - %' THEN attendanceStatus
    ELSE forenoonStatus
  END,
  afternoonStatus = CASE
    WHEN attendanceStatus = 'Present' THEN 'Present'
    WHEN attendanceStatus IN ('Absent', 'Absent-full') THEN 'Absent'
    WHEN attendanceStatus IN ('Holiday', 'Week Off') THEN attendanceStatus
    WHEN attendanceStatus LIKE 'Leave - %' THEN attendanceStatus
    ELSE afternoonStatus
  END
WHERE deletedAt IS NULL
  AND forenoonStatus IS NULL
  AND afternoonStatus IS NULL
  AND (
    attendanceStatus IN ('Present', 'Absent', 'Absent-full', 'Holiday', 'Week Off')
    OR attendanceStatus LIKE 'Leave - %'
  );

COMMIT;

-- Review records that still need punch/shift/leave details before backfill.
SELECT
  attendanceId,
  staffId,
  companyId,
  attendanceDate,
  attendanceStatus,
  workingHours,
  scheduledStartTime,
  scheduledEndTime,
  firstCheckIn,
  lastCheckOut,
  remarks
FROM attendance
WHERE deletedAt IS NULL
  AND (forenoonStatus IS NULL OR afternoonStatus IS NULL)
ORDER BY attendanceDate, staffId;
