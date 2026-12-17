import db from '../models/index.js';

let enabled = false;

export async function initializeNotifications() {
  try {
    await db.sequelize.query('SELECT eventKey FROM notification_events LIMIT 0');
    await db.sequelize.query('SELECT id, createdAt FROM notification_outbox LIMIT 0');
    enabled = true;
  } catch (error) {
    console.warn('[notifications] Outbox unavailable. Apply the notification outbox migrations and restart.', error.message);
  }
  return enabled;
}

const dateLabel = (date) => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
}).format(new Date(date + 'T00:00:00Z'));

const duration = (hours) => {
  const minutes = Math.round(Number(hours) * 60);
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [whole && (whole + (whole === 1 ? ' hour' : ' hours')), rest && (rest + ' min')]
    .filter(Boolean).join(' ') || '0 hours';
};

async function enqueue({ eventKey, staffId, companyId, subject, message }, transaction) {
  const employee = await db.Employee.findOne({
    where: { staffId, companyId },
    attributes: ['firstName', 'lastName', 'officialEmail', 'personalEmail'],
    transaction,
  });
  const recipient = employee?.officialEmail?.trim() || employee?.personalEmail?.trim();
  if (!recipient) {
    console.warn('[notifications] No email address for staff', staffId);
    return;
  }

  try {
    await db.sequelize.query('INSERT INTO notification_events (eventKey) VALUES (:eventKey)', {
      replacements: { eventKey }, transaction,
    });
  } catch (error) {
    if (error.original?.code === 'ER_DUP_ENTRY') return;
    throw error;
  }

  const name = [employee.firstName, employee.lastName].filter(Boolean).join(' ');
  await db.sequelize.query(
    'INSERT INTO notification_outbox (recipient, subject, body) VALUES (:recipient, :subject, :body)',
    { replacements: { recipient, subject, body: 'Dear ' + name + ',\n\n' + message }, transaction },
  );
}

async function queue(event, transaction) {
  if (!enabled) return;
  if (transaction) return enqueue(event, transaction);
  await db.sequelize.transaction((tx) => enqueue(event, tx));
}

export function queueLeaveDecision(leave, historyId, transaction) {
  if (!enabled) return;
  const dates = dateLabel(leave.startDate) + (
    leave.endDate !== leave.startDate ? ' to ' + dateLabel(leave.endDate) : ''
  );
  const half = leave.leaveCategory === 'Half Day' && {
    'First Half': 'Forenoon', 'Second Half': 'Afternoon',
  }[leave.halfDayType];
  const period = dates + (half ? ', ' + half : '');
  return queue({
    eventKey: 'leave-decision:' + historyId,
    staffId: leave.staffId,
    companyId: leave.companyId,
    subject: 'Leave ' + leave.status + ' – ' + period,
    message: 'Your leave for ' + period + ' has been ' + leave.status.toLowerCase() + '.',
  }, transaction);
}

export function queuePermission({ attendance, shift, hours, remaining }, transaction) {
  if (!enabled) return;
  const date = dateLabel(attendance.attendanceDate);
  const half = attendance.forenoonStatus?.startsWith('Permission') ? 'Forenoon (FN)' : 'Afternoon (AN)';
  return queue({
    eventKey: ['permission', attendance.companyId, attendance.staffId, attendance.attendanceDate, hours].join(':'),
    staffId: attendance.staffId,
    companyId: attendance.companyId,
    subject: 'Permission Hours Applied – ' + date,
    message: 'Permission applied: ' + duration(hours) + ' on ' + date + ' (' +
      [shift?.name, half].filter(Boolean).join(', ') + '). Remaining balance: ' + duration(remaining) + '.',
  }, transaction);
}

export function queueAbsence(attendance, half, timings) {
  const date = dateLabel(attendance.attendanceDate);
  return queue({
    eventKey: ['absence', attendance.companyId, attendance.staffId, attendance.attendanceDate].join(':'),
    staffId: attendance.staffId,
    companyId: attendance.companyId,
    subject: 'Absence Noted – ' + date + ', ' + half,
    message: 'You were marked absent on ' + date + ' (' + half + ')' +
      (timings ? ' from ' + timings : '') + '.',
  });
}
