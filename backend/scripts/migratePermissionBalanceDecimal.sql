-- Run once on the payroll database after backing it up.
-- Permission usage can now consume fractional hours (for example, 1.50).
USE erppayroll;

ALTER TABLE staff_details
  MODIFY COLUMN remainingPermissionHours DECIMAL(6, 2) NULL DEFAULT 0;
