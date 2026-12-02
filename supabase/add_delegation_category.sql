-- Adds a Category to delegated tasks (Delegation Form → Category dropdown).
-- Run once in the Supabase SQL editor. Until this runs, the app still works:
-- it stores the category as a "[Category: X]" tag inside task_details instead.

alter table public.delegated_tasks
  add column if not exists category text;

alter table public.delegated_tasks
  drop constraint if exists delegated_tasks_category_check;

alter table public.delegated_tasks
  add constraint delegated_tasks_category_check
  check (
    category is null or category in (
      'Autorocket', 'HR', 'Employee', 'Party', 'Service', 'MIS', 'Admin', 'Management'
    )
  );

-- Move categories saved as tags (before this column existed) into the column.
update public.delegated_tasks
set
  category = trim(substring(task_details from '\[Category:\s*([^\]]+)\]')),
  task_details = trim(regexp_replace(task_details, '\s*\[Category:[^\]]*\]', '', 'g'))
where category is null
  and task_details ~ '\[Category:\s*[^\]]+\]';

notify pgrst, 'reload schema';
