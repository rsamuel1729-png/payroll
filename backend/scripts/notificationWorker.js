import { randomUUID } from 'node:crypto';
import cron from 'node-cron';
import { QueryTypes } from 'sequelize';
import db from '../models/index.js';
import { sendMail } from '../services/mailService.js';

const portalUrl = 'https://erp.nec.edu.in/hrm';
const escapeHtml = (value) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;');

function formatNotification(body) {
  const text = body + '\n\n' + portalUrl;
  const paragraphs = body.split(/\r?\n\r?\n/).map((paragraph) =>
    '<p style="margin:0 0 12px">' + escapeHtml(paragraph).replace(/\r?\n/g, '<br>') + '</p>'
  );
  const html = '<div style="font-family:Arial,sans-serif;font-size:18px;line-height:1.5">' +
    paragraphs.join('') + '<p style="margin:0"><a href="' + portalUrl +
    '">erp.nec.edu.in/hrm</a></p></div>';
  return { text, html };
}

export async function sendQueuedNotifications() {
  await db.sequelize.query(
    "DELETE FROM notification_outbox WHERE status = 'pending' " +
    'AND createdAt <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY) ' +
    'AND (claimToken IS NULL OR nextAttemptAt <= CURRENT_TIMESTAMP)',
  );

  const jobs = await db.sequelize.query(
    "SELECT id, recipient, subject, body, attempts FROM notification_outbox " +
    "WHERE status = 'pending' AND nextAttemptAt <= CURRENT_TIMESTAMP " +
    'AND createdAt > DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY) ORDER BY id LIMIT 25',
    { type: QueryTypes.SELECT },
  );

  for (const job of jobs) {
    const claimToken = randomUUID();
    const replacements = { id: job.id, claimToken };
    const [, claimed] = await db.sequelize.query(
      "UPDATE notification_outbox SET claimToken = :claimToken, " +
      "nextAttemptAt = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 30 MINUTE) " +
      "WHERE id = :id AND status = 'pending' AND nextAttemptAt <= CURRENT_TIMESTAMP " +
      'AND createdAt > DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY)',
      { replacements, type: QueryTypes.UPDATE },
    );
    if (!claimed) continue;

    try {
      await sendMail({ to: job.recipient, subject: job.subject, ...formatNotification(job.body) });
    } catch (error) {
      const delay = Math.min(60, 2 ** Math.min(Number(job.attempts), 6));
      await db.sequelize.query(
        'UPDATE notification_outbox SET attempts = attempts + 1, claimToken = NULL, ' +
        'nextAttemptAt = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL :delay MINUTE) ' +
        'WHERE id = :id AND claimToken = :claimToken',
        { replacements: { ...replacements, delay } },
      );
      console.warn('[notifications] Email attempt failed for outbox row', job.id, error.code || '');
      continue;
    }

    await db.sequelize.query(
      "UPDATE notification_outbox SET status = 'sent' WHERE id = :id AND claimToken = :claimToken",
      { replacements },
    );
  }

  await db.sequelize.query("DELETE FROM notification_outbox WHERE status = 'sent'");
}

export function startNotificationWorker() {
  cron.schedule('* * * * *', async () => {
    try {
      await sendQueuedNotifications();
    } catch (error) {
      console.error('[notifications] Worker failed:', error.message);
    }
  }, { noOverlap: true });
}
