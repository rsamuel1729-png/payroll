-- Run after migrateNotificationOutbox.sql.
-- Existing messages get the migration time because their original queue time was not stored.
ALTER TABLE notification_outbox
  ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD INDEX idx_notification_expiry (status, createdAt);
