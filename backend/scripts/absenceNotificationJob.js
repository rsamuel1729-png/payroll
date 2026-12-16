import cron from 'node-cron';
import { Op, QueryTypes } from 'sequelize';
import db from '../models/index.js';
import { executeFetchPunches } from '../controllers/biometricPunchController.js';
import { queueAbsence } from '../services/notificationOutboxService.js';
import { processAttendanceForDate } from './processAttendance.js';

const timezone = 'Asia/Kolkata';
const secondsPerDay = 86400;

function shiftSeconds(time) {
  if (!time) return null;
  const [hours, minutes, seconds = 0] = String(time).split(':').map(Number);
  return hours * 3600 + minutes * 60 + seconds;
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60) % 1440;
  const hours = Math.floor(minutes / 60);
  const clock = (hours % 12 || 12) + ':' + String(minutes % 60).padStart(2, '0');
  return clock + (hours < 12 ? ' AM' : ' PM') + (seconds >= secondsPerDay ? ' next day' : '');
}

function absenceDetails(row, leave) {
  const absent = (status) => /^absent(?:-full)?$/i.test(status || '');
  const fullLeave = leave.some((request) => request.leaveCategory !== 'Half Day');
  const fn = !fullLeave && absent(row.forenoonStatus) &&
    !leave.some((request) => request.halfDayType === 'First Half');
  const an = !fullLeave && absent(row.afternoonStatus) &&
    !leave.some((request) => request.halfDayType === 'Second Half');
  if (!fn && !an) return null;

  const half = fn && an ? 'Full Day' : fn ? 'Forenoon' : 'Afternoon';
  const start = shiftSeconds(row.scheduledStartTime);
  let end = shiftSeconds(row.scheduledEndTime);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { half };
  if (end <= start) end += secondsPerDay;
  const midpoint = Math.floor((start + end) / 2);
  return { half, timings: formatTime(fn ? start : midpoint) + ' to ' + formatTime(an ? end : midpoint) };
}

async function queuePreviousDayAbsences(date, now) {
  const replacements = { eventKey: 'absence-run:' + date };
  const [completed] = await db.sequelize.query(
    'SELECT eventKey FROM notification_events WHERE eventKey = :eventKey',
    { replacements, type: QueryTypes.SELECT },
  );
  if (completed) return true;

  await executeFetchPunches(null, { requireSuccessfulSync: true });
  // The attendance processor reads the date in the server's local timezone.
  await processAttendanceForDate(new Date(date + 'T12:00:00'));

  const [rows, approvedLeave] = await Promise.all([
    db.Attendance.findAll({
      where: { attendanceDate: date },
      include: [
        { model: db.ShiftType, as: 'shiftType', attributes: ['allowCheckOutAfter'] },
        {
          model: db.Employee, as: 'employee', attributes: [],
          where: { status: 'Active', employmentStatus: 'Active' },
        },
      ],
    }),
    db.LeaveRequest.findAll({
      where: { status: 'Approved', startDate: { [Op.lte]: date }, endDate: { [Op.gte]: date } },
      attributes: ['staffId', 'companyId', 'leaveCategory', 'halfDayType'],
    }),
  ]);
  const leaveByStaff = new Map();
  for (const request of approvedLeave) {
    const key = request.companyId + ':' + request.staffId;
    if (!leaveByStaff.has(key)) leaveByStaff.set(key, []);
    leaveByStaff.get(key).push(request);
  }

  let complete = true;
  for (const row of rows) {
    const start = shiftSeconds(row.scheduledStartTime);
    const end = shiftSeconds(row.scheduledEndTime);
    if (Number.isFinite(start) && Number.isFinite(end)) {
      const shiftEnd = new Date(date + 'T00:00:00+05:30').getTime() +
        (end + (end <= start ? secondsPerDay : 0) + Number(row.shiftType?.allowCheckOutAfter || 0) * 60) * 1000;
      if (now.getTime() < shiftEnd) {
        complete = false;
        continue;
      }
    }
    if (!row.forenoonStatus || !row.afternoonStatus) continue;
    const leave = leaveByStaff.get(row.companyId + ':' + row.staffId) || [];
    const details = absenceDetails(row, leave);
    if (details) await queueAbsence(row, details.half, details.timings);
  }
  if (complete) {
    await db.sequelize.query(
      'INSERT INTO notification_events (eventKey) VALUES (:eventKey) ON DUPLICATE KEY UPDATE eventKey = :eventKey',
      { replacements },
    );
  }
  return complete;
}

export function startAbsenceNotificationJob() {
  let completedDate;
  let retryAfter = 0;
  cron.schedule('* * * * *', async () => {
    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
    const date = new Date(Date.parse(today + 'T00:00:00Z') - secondsPerDay * 1000)
      .toISOString().slice(0, 10);
    if (completedDate === date || now.getTime() < retryAfter) return;

    retryAfter = now.getTime() + 5 * 60 * 1000;
    try {
      if (await queuePreviousDayAbsences(date, now)) completedDate = date;
    } catch (error) {
      console.error('[notifications] Absence processing deferred:', error.message);
    }
  }, { timezone, noOverlap: true });
}
