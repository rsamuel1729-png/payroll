USE erppayroll;

-- Overall completion check: unresolvedRows should be 0.
SELECT
  COUNT(*) AS activeAttendanceRows,
  SUM(forenoonStatus IS NULL OR afternoonStatus IS NULL) AS unresolvedRows
FROM attendance
WHERE deletedAt IS NULL;

-- Review the old-to-new mapping totals.
SELECT
  attendanceStatus AS legacyStatus,
  forenoonStatus,
  afternoonStatus,
  COUNT(*) AS records
FROM attendance
WHERE deletedAt IS NULL
GROUP BY attendanceStatus, forenoonStatus, afternoonStatus
ORDER BY attendanceStatus, forenoonStatus, afternoonStatus;

-- Exception check: should return no rows for the mappings used by the scripts.
SELECT
  attendanceId,
  staffId,
  attendanceDate,
  attendanceStatus,
  forenoonStatus,
  afternoonStatus
FROM attendance
WHERE deletedAt IS NULL
  AND (
    forenoonStatus IS NULL
    OR afternoonStatus IS NULL
    OR (attendanceStatus = 'Present'
        AND (forenoonStatus <> 'Present' OR afternoonStatus <> 'Present'))
    OR (attendanceStatus IN ('Absent', 'Absent-full')
        AND (forenoonStatus <> 'Absent' OR afternoonStatus <> 'Absent'))
    OR (attendanceStatus IN ('Holiday', 'Week Off')
        AND (forenoonStatus <> attendanceStatus OR afternoonStatus <> attendanceStatus))
    OR (attendanceStatus LIKE 'Leave - %'
        AND (forenoonStatus <> attendanceStatus OR afternoonStatus <> attendanceStatus))
    OR (attendanceStatus = 'Half-day-FN'
        AND (forenoonStatus NOT LIKE 'Leave - %' OR afternoonStatus <> 'Present'))
    OR (attendanceStatus = 'Half-day-AN'
        AND (forenoonStatus <> 'Present' OR afternoonStatus NOT LIKE 'Leave - %'))
    OR (attendanceStatus = 'Absent-half'
        AND NOT (
          (forenoonStatus = 'Present' AND afternoonStatus = 'Absent')
          OR (forenoonStatus = 'Absent' AND afternoonStatus = 'Present')
        ))
    OR (attendanceStatus LIKE 'Permission-%'
        AND NOT (
          (forenoonStatus LIKE 'Permission-%' AND afternoonStatus = 'Present')
          OR (forenoonStatus = 'Present' AND afternoonStatus LIKE 'Permission-%')
        ))
  )
ORDER BY attendanceDate, staffId, attendanceId;
