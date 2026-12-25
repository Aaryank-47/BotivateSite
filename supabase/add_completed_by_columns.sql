-- Track who marked any task as Completed (audit trail across all task tables)
-- Safe to run multiple times (IF NOT EXISTS).

ALTER TABLE IF EXISTS delegated_tasks
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS checklist_occurrences
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS checklist_tasks
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS weekly_call_occurrences
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS weekly_calls
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS user_tasks
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS task_subtasks
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS mis_task_occurrences
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;

ALTER TABLE IF EXISTS mis_tasks
  ADD COLUMN IF NOT EXISTS completed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name TEXT;
