const normalize = (value) => String(value || '').trim().toLowerCase();

const toMillis = (value, anchorDate) => {
  if (!value) return null;
  const timeMatch = String(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeMatch && anchorDate) {
    const base = new Date(`${String(anchorDate).slice(0, 10)}T00:00:00`);
    if (!Number.isNaN(base.getTime())) {
      base.setHours(Number(timeMatch[1]), Number(timeMatch[2]), Number(timeMatch[3] || 0), 0);
      return base.getTime();
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  const millis = date.getTime();
  return Number.isFinite(millis) ? millis : null;
};

const buildLeaveStatus = (status, leaveTypeName) => {
  if (/^leave\s*-\s*/i.test(String(status || '').trim())) return String(status).trim();
  const name = String(leaveTypeName || '').trim();
  return name ? `Leave - ${name}` : 'Leave';
};

const getHalfDayPunchSide = ({ firstCheckIn, lastCheckOut, shiftStartTime, shiftEndTime, attendanceDate }) => {
  let start = toMillis(shiftStartTime, attendanceDate);
  let end = toMillis(shiftEndTime, attendanceDate);
  let first = toMillis(firstCheckIn);
  let last = toMillis(lastCheckOut);
  if (start === null || end === null || first === null || last === null) return null;

  if (end <= start) end += 24 * 60 * 60 * 1000;
  while (first < start - 12 * 60 * 60 * 1000) first += 24 * 60 * 60 * 1000;
  while (last < first) last += 24 * 60 * 60 * 1000;

  const midpoint = start + Math.floor((end - start) / 2);
  if (last <= midpoint) return 'FN';
  if (first >= midpoint) return 'AN';

  // Punches span both halves. Use the longer portion of the punch span as
  // the worked half; ties resolve to FN to keep the result deterministic.
  const fnSpan = Math.max(0, Math.min(last, midpoint) - Math.max(first, start));
  const anSpan = Math.max(0, Math.min(last, end) - Math.max(first, midpoint));
  return fnSpan >= anSpan ? 'FN' : 'AN';
};

const getPermissionSide = ({
  firstCheckIn,
  lastCheckOut,
  shiftStartTime,
  shiftEndTime,
  isLate,
  isEarlyExit,
  attendanceDate,
}) => {
  const first = toMillis(firstCheckIn);
  const last = toMillis(lastCheckOut);
  const start = toMillis(shiftStartTime, attendanceDate);
  let end = toMillis(shiftEndTime, attendanceDate);

  if (start !== null && end !== null && end <= start) end += 24 * 60 * 60 * 1000;
  const lateGap = first !== null && start !== null ? Math.max(0, first - start) : 0;
  const earlyGap = last !== null && end !== null ? Math.max(0, end - last) : 0;
  const hasLate = Boolean(isLate) || lateGap > 0;
  const hasEarly = Boolean(isEarlyExit) || earlyGap > 0;

  if (hasLate && !hasEarly) return 'FN';
  if (hasEarly && !hasLate) return 'AN';
  if (hasLate && hasEarly) return lateGap > earlyGap ? 'FN' : 'AN';

  // A permission status without a usable punch/shift distinction is unusual;
  // place it in the afternoon as the common early-exit case.
  return 'AN';
};

export const splitAttendanceStatus = ({
  status,
  attendanceDate,
  leaveTypeName,
  halfDayType,
  firstCheckIn,
  lastCheckOut,
  shiftStartTime,
  shiftEndTime,
  isLate = false,
  isEarlyExit = false,
}) => {
  const raw = String(status || '').trim();
  const value = normalize(raw);

  if (value === 'present') return { forenoonStatus: 'Present', afternoonStatus: 'Present' };
  if (value === 'absent' || value === 'absent-full' || value === 'absent-full day') {
    return { forenoonStatus: 'Absent', afternoonStatus: 'Absent' };
  }
  if (value === 'holiday' || value === 'week off') {
    return { forenoonStatus: raw, afternoonStatus: raw };
  }
  if (value === 'late' || value === 'early exit') {
    return { forenoonStatus: 'Present', afternoonStatus: 'Present' };
  }
  if (/^leave\s*-\s*/i.test(raw)) {
    return { forenoonStatus: raw, afternoonStatus: raw };
  }
  if (value === 'leave-permission-insufficient') {
    const leaveStatus = buildLeaveStatus('', leaveTypeName);
    return { forenoonStatus: leaveStatus, afternoonStatus: leaveStatus };
  }
  if (/^permission(?:-|\b)/i.test(raw)) {
    const side = getPermissionSide({
      firstCheckIn,
      lastCheckOut,
      shiftStartTime,
      shiftEndTime,
      isLate,
      isEarlyExit,
      attendanceDate,
    });
    return side === 'FN'
      ? { forenoonStatus: raw, afternoonStatus: 'Present' }
      : { forenoonStatus: 'Present', afternoonStatus: raw };
  }
  if (value === 'absent-half') {
    const workedHalf = getHalfDayPunchSide({ firstCheckIn, lastCheckOut, shiftStartTime, shiftEndTime, attendanceDate });
    if (workedHalf === 'FN') return { forenoonStatus: 'Present', afternoonStatus: 'Absent' };
    if (workedHalf === 'AN') return { forenoonStatus: 'Absent', afternoonStatus: 'Present' };
    return { forenoonStatus: 'Absent', afternoonStatus: 'Absent' };
  }
  if (value === 'half-day-fn') {
    return { forenoonStatus: buildLeaveStatus(raw, leaveTypeName), afternoonStatus: 'Present' };
  }
  if (value === 'half-day-an') {
    return { forenoonStatus: 'Present', afternoonStatus: buildLeaveStatus(raw, leaveTypeName) };
  }
  if (value === 'half-day') {
    const explicitHalf = normalize(halfDayType);
    const workedHalf = explicitHalf
      ? (explicitHalf.includes('second') || explicitHalf.includes('an') ? 'AN' : 'FN')
      : getHalfDayPunchSide({ firstCheckIn, lastCheckOut, shiftStartTime, shiftEndTime, attendanceDate });
    return workedHalf === 'AN'
      ? { forenoonStatus: 'Absent', afternoonStatus: 'Present' }
      : { forenoonStatus: 'Present', afternoonStatus: 'Absent' };
  }

  // Preserve any legacy status not covered by the split rules in both halves.
  return { forenoonStatus: raw || 'Absent', afternoonStatus: raw || 'Absent' };
};

export const combineAttendanceHalfStatuses = (forenoonStatus, afternoonStatus) => {
  const fn = String(forenoonStatus || '').trim();
  const an = String(afternoonStatus || '').trim();
  const fnLower = normalize(fn);
  const anLower = normalize(an);

  if (!fn || !an) return fn || an || '';
  if (fnLower === anLower) return fn;
  if (fnLower === 'present' && anLower === 'absent') return 'Absent-half';
  if (fnLower === 'absent' && anLower === 'present') return 'Absent-half';
  if (/^leave\s*-\s*/i.test(fn) && anLower === 'present') return 'Half-day-FN';
  if (fnLower === 'present' && /^leave\s*-\s*/i.test(an)) return 'Half-day-AN';
  if (/^permission(?:-|\b)/i.test(fn) && anLower === 'present') return fn;
  if (fnLower === 'present' && /^permission(?:-|\b)/i.test(an)) return an;
  return `${fn} / ${an}`;
};
