USE erppayroll;

-- Stage 1 of the attendance status split.
-- Keep attendanceStatus so the current application continues to work.
-- Run this once, before updating the application code.
ALTER TABLE attendance
  ADD COLUMN forenoonStatus VARCHAR(100) NULL AFTER attendanceStatus,
  ADD COLUMN afternoonStatus VARCHAR(100) NULL AFTER forenoonStatus;

-- Confirm that the new columns exist. They are intentionally still NULL here;
-- the backfill is a separate step after the existing status data is reviewed.
SHOW COLUMNS FROM attendance
  WHERE Field IN ('attendanceStatus', 'forenoonStatus', 'afternoonStatus');
