USE erppayroll;

-- Run only after the updated backend is running and the verification query
-- below returns unresolvedRows = 0. This is the irreversible final schema step.
SELECT
  COUNT(*) AS activeAttendanceRows,
  SUM(forenoonStatus IS NULL OR afternoonStatus IS NULL) AS unresolvedRows
FROM attendance
WHERE deletedAt IS NULL;

-- After confirming unresolvedRows = 0, remove the old single-status column.
-- The existing index is tied to attendanceStatus, so drop it first.
ALTER TABLE attendance
  MODIFY COLUMN forenoonStatus VARCHAR(100) NOT NULL,
  MODIFY COLUMN afternoonStatus VARCHAR(100) NOT NULL,
  DROP INDEX idx_attendance_status,
  DROP COLUMN attendanceStatus;

-- Confirm the final schema contains only the two half-day status columns.
SHOW COLUMNS FROM attendance
  WHERE Field IN ('attendanceStatus', 'forenoonStatus', 'afternoonStatus');
