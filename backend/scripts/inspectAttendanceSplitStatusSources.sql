USE erppayroll;

-- Read-only review of attendance rows not yet split into the two half-day
-- status columns. Shows the best matching approved leave request and valid
-- biometric punch times for each attendance row.
SELECT
  a.attendanceId,
  a.staffId,
  a.companyId,
  a.attendanceDate,
  a.attendanceStatus,
  a.workingHours,
  a.scheduledStartTime,
  a.scheduledEndTime,
  a.firstCheckIn,
  a.lastCheckOut,
  a.remarks,
  (
    SELECT lr.leaveRequestId
    FROM leave_requests lr
    WHERE lr.staffId = a.staffId
      AND lr.companyId = a.companyId
      AND lr.status = 'Approved'
      AND lr.deletedAt IS NULL
      AND a.attendanceDate BETWEEN lr.startDate AND lr.endDate
    ORDER BY lr.leaveRequestId DESC
    LIMIT 1
  ) AS approvedLeaveRequestId,
  (
    SELECT lr.leaveCategory
    FROM leave_requests lr
    WHERE lr.staffId = a.staffId
      AND lr.companyId = a.companyId
      AND lr.status = 'Approved'
      AND lr.deletedAt IS NULL
      AND a.attendanceDate BETWEEN lr.startDate AND lr.endDate
    ORDER BY lr.leaveRequestId DESC
    LIMIT 1
  ) AS approvedLeaveCategory,
  (
    SELECT lr.halfDayType
    FROM leave_requests lr
    WHERE lr.staffId = a.staffId
      AND lr.companyId = a.companyId
      AND lr.status = 'Approved'
      AND lr.deletedAt IS NULL
      AND a.attendanceDate BETWEEN lr.startDate AND lr.endDate
    ORDER BY lr.leaveRequestId DESC
    LIMIT 1
  ) AS approvedHalfDayType,
  (
    SELECT CONCAT('Leave - ', COALESCE(NULLIF(lt.name, ''), NULLIF(lt.leaveTypeName, ''), 'Leave'))
    FROM leave_requests lr
    LEFT JOIN leave_types lt ON lt.leaveTypeId = lr.leaveTypeId
    WHERE lr.staffId = a.staffId
      AND lr.companyId = a.companyId
      AND lr.status = 'Approved'
      AND lr.deletedAt IS NULL
      AND a.attendanceDate BETWEEN lr.startDate AND lr.endDate
    ORDER BY lr.leaveRequestId DESC
    LIMIT 1
  ) AS approvedLeaveStatus,
  (
    SELECT GROUP_CONCAT(
      DATE_FORMAT(bp.punchTimestamp, '%Y-%m-%d %H:%i:%s')
      ORDER BY bp.punchTimestamp
      SEPARATOR ', '
    )
    FROM biometric_punches bp
    WHERE bp.staffId = a.staffId
      AND bp.companyId = a.companyId
      AND bp.punchDate = a.attendanceDate
      AND bp.status = 'Valid'
      AND bp.deletedAt IS NULL
  ) AS validPunchTimes
FROM attendance a
WHERE a.deletedAt IS NULL
  AND (a.forenoonStatus IS NULL OR a.afternoonStatus IS NULL)
ORDER BY a.attendanceDate, a.staffId, a.attendanceId;
