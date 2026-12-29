-- Speeds up batched purge of old read notifications (Phase 5 retention).
CREATE INDEX "notifications_read_created_at_idx" ON "notifications" ("created_at")
WHERE "is_read" = true;