/**
 * MIS Dashboard — calculation rules (pure functions, no Supabase).
 *
 * Every source of work is turned into one common MisWorkItem, then counted per person for
 * a date range. Sources:
 *
 *   main      user_tasks          owner = assigned_member_1      (New System / System Actual /
 *                                                                 System Dummy / Edit & Update /
 *                                                                 Error / Complaint / Meeting)
 *   issue     task_subtasks       owner = assigned_member_1      (rework raised after Testing /
 *                                                                 Approval / Inform failed)
 *   testing   task_testing        owner = tester_id
 *   delegation delegated_tasks    owner = assigned_to
 *   checklist checklist_occurrences owner = assigned_to
 *   weeklycall weekly_call_occurrences owner = calling_person_id (else the template's caller)
 *   mistask   mis_task_occurrences  owner = assigned_user_id (else the template's assignee)
 *   stage     Task Table assigning / Assign Tester / Approval For Delivery (Chetan), Inform To Customer (Khushi)
 *
 * Dates — the deadline is NEVER changed by the MIS; it is read exactly as the Task Table shows it:
 *   plannedAt  the deadline = expected_date_to_close, else time_required, else given_date
 *              (same as the Task Table's delay column). Decides the period and lateness.
 *              Late = finished after the deadline (same as calcDelay in utils/dateFormatters).
 *   assignedAt when the task was assigned to the person (assigned_at). Only DISPLAYED: the
 *              person's countdown ("days since assign" / "days taken") runs from here.
 *   timeRequired the admin's Time Required, shown next to the deadline.
 *   revisions  how often the expected date was moved later (display only; needs the
 *              first_expected_date / expected_date_revisions columns from the migration).
 *
 * A main task counts as DONE for its developer as soon as it is handed over (status In Testing
 * or Completed, completed_at set). A failed test / approval / inform later is not undone on
 * the main task: it creates a separate Issue task (task_subtasks) for the same owner, which
 * is counted on its own and also shows up as "Issues raised" (rework) on that person.
 */

const DAY = 86400000;

// ─── Local-calendar date helpers (never toISOString for calendar days) ───────

const pad = (n) => String(n).padStart(2, "0");

/** 'YYYY-MM-DD' in local time. */
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses a DB value. A bare 'YYYY-MM-DD' is a local calendar day; `endOfDay` puts it at
 * 23:59:59 (a date-only due date is due until the end of that day).
 */
export const toDate = (value, { endOfDay = false } = {}) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const s = String(value).trim();
  if (DATE_ONLY.test(s)) {
    const [y, m, d] = s.split("-").map(Number);
    return endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d);
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

/** Whole calendar days from a to b (b later → positive). */
export const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);

/** Weekly review window: Monday to Saturday of the week containing `date` (Sunday → previous week). */
export const weekRange = (date = new Date()) => {
  const d = startOfDay(date);
  const dow = d.getDay(); // 0 = Sunday
  const monday = new Date(d);
  monday.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1));
  const saturday = new Date(monday);
  saturday.setDate(monday.getDate() + 5);
  return { from: dayKey(monday), to: dayKey(saturday) };
};

export const monthRange = (date = new Date()) => {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return { from: dayKey(first), to: dayKey(last) };
};

export const previousWeekRange = (date = new Date()) => {
  const d = startOfDay(date);
  d.setDate(d.getDate() - 7);
  return weekRange(d);
};

export const previousMonthRange = (date = new Date()) =>
  monthRange(new Date(date.getFullYear(), date.getMonth() - 1, 1));

/** A period longer than 8 days is a month (same rule as the reference build). */
export const periodTypeOf = (from, to) =>
  daysBetween(toDate(from), toDate(to)) + 1 > 8 ? "MONTHLY" : "WEEKLY";

export const formatDay = (value) => {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

/** A date-only deadline is stored as 23:59:59.999 of that day (see toDate endOfDay). */
const isEndOfDayMarker = (d) => d.getHours() === 23 && d.getMinutes() === 59 && d.getSeconds() === 59 && d.getMilliseconds() === 999;

/** "05:00 PM" from a stored time text ("17:00", "17:00:00", "5:00 PM"); null if unreadable. */
export const formatTimeText = (text) => {
  const m = String(text || "").trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (m[3]) h = (h % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  if (h > 23 || min > 59) return null;
  return new Date(2000, 0, 1, h, min).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
};

/**
 * "05 Dec 2026, 05:30 pm". A date-only value (end-of-day marker or exact midnight) shows only the
 * date, or the date with `timeText` (delegation target_time / checklist task_time) when one was set.
 */
export const formatDateTime = (value, timeText = null) => {
  const d = toDate(value);
  if (!d) return "—";
  const date = formatDay(d);
  const midnight = d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0;
  if (isEndOfDayMarker(d) || midnight) {
    const t = formatTimeText(timeText);
    return t ? `${date}, ${t}` : date;
  }
  return `${date}, ${d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })}`;
};

/** Delay like the Task List's calcDelay: "1d 2h 30m". */
export const formatDuration = (ms) => {
  if (!ms || ms <= 0) return "0m";
  const total = Math.floor(ms / 60000);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  return [d ? `${d}d` : "", d || h ? `${h}h` : "", `${m}m`].filter(Boolean).join(" ");
};

export const formatRange = (from, to) => `${formatDay(from)} – ${formatDay(to)}`;

// ─── Work types ─────────────────────────────────────────────────────────────

export const SYSTEM_TYPES = ["New System", "System Actual", "System Dummy"];

/** Groups shown in the person pop-up, in this order. */
export const CATEGORY_ORDER = [
  "New System",
  "System Actual",
  "System Dummy",
  "Existing System Edit & Update",
  "Error Received",
  "Complaint Report",
  "Meeting",
  "Other Task",
  "Issue / Rework",
  "Testing",
  "Delegation",
  "Checklist",
  "Weekly Call",
  "MIS Task",
  "Task Assigning",
  "Assign Tester",
  "Approval For Delivery",
  "Inform To Customer",
  "Assign Delegation",
  "Assign Checklist",
  "Assign Weekly Calls",
  "Assign MIS Task",
];

// ─── Submission pages ───────────────────────────────────────────────────────

/** "Assign …" rows only count what was assigned: no target / pending, so they never change the score. */
export const ASSIGN_CATEGORIES = ["Assign Delegation", "Assign Checklist", "Assign Weekly Calls", "Assign MIS Task"];

const CD_PERMS = ["checklist-pending", "checklist", "checklist-delegation"];
const CD_ASSIGN_PERMS = ["checklist-assign", "checklist", "checklist-delegation"];
const TASK_CATEGORIES = [...SYSTEM_TYPES, "Existing System Edit & Update", "Error Received", "Complaint Report", "Meeting", "Other Task", "Issue / Rework"];

/** The Party System Tasks page holds every task type and its issues, so the pop-up shows them as one row. */
const PARTY_ROW = "Party System Tasks";

/** [category (or PARTY_ROW), sidebar permissions that open its page] */
const PAGE_ROWS = [
  [PARTY_ROW, ["pending-tasks", "pendingtask"]],
  ["Testing", ["tester"]],
  ["Delegation", ["delegation-tasks", "delegation", ...CD_PERMS]],
  ["Checklist", CD_PERMS],
  ["Weekly Call", CD_PERMS],
  ["MIS Task", ["mis-tasks", ...CD_PERMS]],
  ["Assign Tester", ["assign-tester"]],
  ["Approval For Delivery", ["approval-delivery"]],
  ["Inform To Customer", ["inform-customer"]],
  ["Assign Delegation", ["delegation-form", "delegation"]],
  ["Assign Checklist", CD_ASSIGN_PERMS],
  ["Assign Weekly Calls", CD_ASSIGN_PERMS],
  ["Assign MIS Task", ["mis-tasks"]],
];

// same fallbacks as the Sidebar when a user has no permission saved
const DEFAULT_PERMS = {
  hod: ["pending-tasks", "delegation-form", "delegation-tasks", "checklist-assign", "checklist-pending", "assign-tester", "tester", "approval-delivery"],
  employee: ["pending-tasks", "checklist-pending", "delegation-tasks", "tester"],
};

/** Chetan's fixed rows (Inform To Customer is Khushi's, so it is not one of them). */
export const CHETAN_ROWS = [
  PARTY_ROW,
  "Testing",
  "Delegation",
  "Checklist",
  "Weekly Call",
  "MIS Task",
  "Task Assigning",
  "Assign Tester",
  "Approval For Delivery",
  "Assign Delegation",
  "Assign Checklist",
  "Assign Weekly Calls",
  "Assign MIS Task",
];

/** Rows that stay in a person's breakdown even at 0: one for every page they can submit from. */
export const pagesOf = (role, permission) => {
  let perm = permission;
  if (typeof perm === "string") {
    try {
      perm = JSON.parse(perm);
    } catch {
      perm = null;
    }
  }
  const r = norm(role);
  const keys = Object.keys(perm || {}).filter((k) => perm[k] === true);
  const all = r === "superadmin" || perm?.all === true || (r === "admin" && !keys.length);
  const own = new Set(keys.length ? keys : DEFAULT_PERMS[r] || []);
  // admins always get MIS Tasks unless it is switched off (Sidebar ADMIN_REQUIRED_PERMS)
  if (r === "admin" && perm?.["mis-tasks"] !== false) own.add("mis-tasks");
  return PAGE_ROWS.filter(([name, perms]) => {
    // only admins can create MIS tasks
    if (name === "Assign MIS Task" && r !== "admin" && r !== "superadmin") return false;
    return all || perms.some((p) => own.has(p));
  }).map(([name]) => name);
};

/** Row names that differ from the category: the page's own name. */
const ROW_LABELS = { Testing: "Tester", "Task Assigning": "Party System Task Assigning" };

/**
 * Rows shown in the pop-up, [{ name, cats }]: the person's pages plus anything that has numbers.
 * All task types and issues are merged into Party System Tasks.
 */
export const breakdownRows = (row) => {
  const hasData = (c) => (row.byCategory?.[c]?.target || 0) + (row.byCategory?.[c]?.allPending || 0) + (row.assigned?.[c]?.length || 0) > 0;
  const pages = new Set(row.pages || []);
  const rows = CATEGORY_ORDER.filter((c) => !TASK_CATEGORIES.includes(c) && (pages.has(c) || hasData(c))).map((c) => ({
    name: ROW_LABELS[c] || c,
    cats: [c],
  }));
  if (pages.has(PARTY_ROW) || TASK_CATEGORIES.some(hasData)) rows.unshift({ name: PARTY_ROW, cats: TASK_CATEGORIES });
  return rows;
};

/** What one person assigned from each "Assign …" page inside [from, to], newest first: { category: [record] }. */
export const listAssigned = (list, from, to) => {
  const start = toDate(from);
  const end = toDate(to, { endOfDay: true });
  const out = {};
  for (const a of [...list].sort((x, y) => y.at - x.at)) if (a.at >= start && a.at <= end) (out[a.category] ||= []).push(a);
  return out;
};

export const normalizeWorkType = (raw) => {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "Other Task";
  if (/system\s*actual/.test(s)) return "System Actual";
  if (/system\s*dummy/.test(s)) return "System Dummy";
  if (/new\s*system/.test(s)) return "New System";
  if (s.includes("existing") || (s.includes("edit") && s.includes("update"))) return "Existing System Edit & Update";
  if (s.includes("error")) return "Error Received";
  if (s.includes("complain")) return "Complaint Report";
  if (s.includes("meeting")) return "Meeting";
  return "Other Task";
};

const norm = (v) => String(v ?? "").trim().toLowerCase();

// ─── Builders: DB rows → MisWorkItem ────────────────────────────────────────

/**
 * @typedef {Object} MisWorkItem
 * @property {string} key        unique id, e.g. "main:123"
 * @property {string} source     main | issue | testing | delegation | checklist | weeklycall | mistask
 * @property {string} category   one of CATEGORY_ORDER
 * @property {number} ownerId
 * @property {string} ref        TASK-00047 / TASK-00047-1-F / DLG-00012 …
 * @property {string} label      short description
 * @property {string} company
 * @property {Date|null} assignedAt when this person got the work (countdown start)
 * @property {Date|null} [timeRequired] admin's Time Required (display only)
 * @property {Date}   plannedAt  the deadline as stored (period + lateness)
 * @property {Date|null} [dueAt]  delegation only: extended target date
 * @property {Date|null} doneAt
 * @property {Date|null} raisedAt  when the item was created (issues raised)
 * @property {boolean} pending
 * @property {boolean} late       done after plannedAt (day level)
 * @property {number} delayDays   days past the deadline (done: at completion; pending: till now)
 * @property {number|null} daysFromAssign  days taken since assignment (done) / running (pending)
 * @property {number} revisions   times the due date was moved later
 * @property {string} status
 * @property {string} [relation]  issue type (Testing Issue / Approval Not Done …)
 */

const finish = (item, now) => {
  const planned = item.plannedAt;
  const end = item.pending ? now : item.doneAt;
  const overMs = planned && end ? end - planned : 0;
  // same as calcDelay: late as soon as the deadline time has passed
  item.late = !item.pending && overMs > 0;
  item.overdue = item.pending && overMs > 0;
  item.delayDays = overMs > 0 ? Math.ceil(overMs / DAY) : 0;
  item.delayMs = overMs > 0 ? overMs : 0;
  // countdown from the day it was assigned: days taken (done) or days running (pending)
  item.daysFromAssign = item.assignedAt && end ? Math.max(0, daysBetween(item.assignedAt, end)) : null;
  return item;
};

/** Deadline of a main / issue task, read as stored (never shifted). */
export const taskDeadline = (row) => ({
  plannedAt: toDate(row.expected_date_to_close) || toDate(row.time_required) || toDate(row.given_date) || toDate(row.created_at),
  assignedAt: toDate(row.assigned_at) || toDate(row.given_date) || toDate(row.created_at),
  timeRequired: toDate(row.time_required),
});

/** Times the expected date was moved later (needs migration_mis_dashboard.sql to be counted). */
const revisionsOf = (row) => {
  if (row.expected_date_revisions != null && Number(row.expected_date_revisions) > 0) return Number(row.expected_date_revisions);
  const first = toDate(row.first_expected_date);
  const now = toDate(row.expected_date_to_close);
  return first && now && daysBetween(first, now) > 0 ? 1 : 0;
};

const companyOf = (row) => row.company?.company_name || row.company?.name || "";

const shortText = (s, n = 90) => {
  const v = String(s || "").replace(/\s+/g, " ").trim();
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
};

/** user_tasks row → item (null when it carries no work for anybody). */
export const fromMainTask = (row, now = new Date()) => {
  const st = norm(row.status);
  if (st === "cancelled") return null;
  const ownerId = Number(row.assigned_member_1) || null;
  if (!ownerId) return null; // never handed to anybody yet (planning)
  const { plannedAt, assignedAt, timeRequired } = taskDeadline(row);
  if (!plannedAt) return null;
  const done = st === "completed" || st === "in testing";
  return finish(
    {
      key: `main:${row.id}`,
      source: "main",
      category: normalizeWorkType(row.type_of_work),
      ownerId,
      ref: row.task_no || `TASK-${row.id}`,
      label: shortText(row.description_of_work),
      company: companyOf(row),
      system: row.systems?.name || "",
      assignedAt,
      timeRequired,
      plannedAt,
      doneAt: done ? toDate(row.completed_at) || toDate(row.approved_at) || toDate(row.updated_at) : null,
      raisedAt: toDate(row.given_date) || toDate(row.created_at),
      pending: !done,
      revisions: revisionsOf(row),
      status: row.status || "Pending",
    },
    now
  );
};

/** task_subtasks row (issue / rework task) → item. */
export const fromIssueTask = (row, now = new Date()) => {
  const st = norm(row.status);
  if (st === "cancelled") return null;
  const ownerId = Number(row.assigned_member_1) || null;
  if (!ownerId) return null;
  const { plannedAt, assignedAt, timeRequired } = taskDeadline(row);
  if (!plannedAt) return null;
  const done = st === "completed";
  return finish(
    {
      key: `issue:${row.id}`,
      source: "issue",
      category: "Issue / Rework",
      ownerId,
      ref: row.task_no || `TASK-${row.id}`,
      label: shortText(row.issue_remarks || row.description_of_work),
      company: companyOf(row),
      system: row.systems?.name || "",
      workType: normalizeWorkType(row.type_of_work),
      relation: row.relation_type || "Testing Issue",
      assignedAt,
      timeRequired,
      plannedAt,
      doneAt: done ? toDate(row.completed_at) || toDate(row.updated_at) : null,
      raisedAt: toDate(row.given_date) || toDate(row.created_at),
      pending: !done,
      revisions: revisionsOf(row),
      status: row.status || "Pending",
    },
    now
  );
};

/** task_testing row (one tester's part of a delivery) → item. */
export const fromTesting = (row, now = new Date()) => {
  const ownerId = Number(row.tester_id) || null;
  if (!ownerId) return null; // not assigned to a tester yet
  const plannedAt = toDate(row.expected_testing_date, { endOfDay: true }) || toDate(row.assigned_at) || toDate(row.created_at);
  if (!plannedAt) return null;
  const st = norm(row.test_status || "Pending");
  const done = st !== "pending";
  const taskNo = row.subtask?.task_no || row.task?.task_no || `TASK-${row.task_id}`;
  const suffix = row.tester_type ? `-${row.tester_type === "Backend" ? "B" : "F"}` : "";
  return finish(
    {
      key: `testing:${row.id}`,
      source: "testing",
      category: "Testing",
      ownerId,
      ref: `${taskNo}${suffix}`,
      label: `${row.tester_type || ""} test · ${row.type_of_product || ""}`.trim(),
      assignedAt: toDate(row.assigned_at) || toDate(row.created_at),
      company: companyOf(row),
      system: row.system?.name || "",
      plannedAt,
      dueAt: plannedAt,
      doneAt: done ? toDate(row.tested_at) || toDate(row.updated_at) : null,
      raisedAt: toDate(row.assigned_at) || toDate(row.created_at),
      pending: !done,
      revisions: 0,
      status: row.test_status || "Pending",
    },
    now
  );
};

const delegationDoneAt = (row) => {
  const day = toDate(row.actual_date);
  const upd = toDate(row.updated_at);
  if (day && upd && dayKey(day) === dayKey(upd)) return upd;
  return day || upd;
};

/** delegated_tasks row → item. new_target_date is a revision of planned_date. */
export const fromDelegation = (row, now = new Date()) => {
  const ownerId = Number(row.assigned_to) || null;
  if (!ownerId) return null;
  const st = norm(row.status);
  if (st === "cancelled") return null;
  const plannedAt = toDate(row.planned_date, { endOfDay: true }) || toDate(row.target_date, { endOfDay: true });
  if (!plannedAt) return null;
  const dueAt = toDate(row.new_target_date, { endOfDay: true }) || plannedAt;
  const done = st === "completed";
  const item = finish(
    {
      key: `delegation:${row.id}`,
      source: "delegation",
      category: "Delegation",
      ownerId,
      ref: row.serial_number || `DLG-${row.id}`,
      label: shortText(String(row.task_details || "").replace(/\[(Target Time|Category):[^\]]*\]/gi, "")),
      assignedAt: toDate(row.created_at),
      plannedTimeText: row.target_time || (String(row.task_details || "").match(/\[Target Time:\s*([^\s\]]+)\]/i) || [])[1] || null,
      dueTimeText: row.new_target_time || row.target_time || null,
      company: "",
      system: "",
      plannedAt,
      dueAt,
      // actual_date is a bare day; updated_at carries the real completion time when it is that day
      doneAt: done ? delegationDoneAt(row) : null,
      raisedAt: toDate(row.created_at),
      pending: !done,
      revisions: daysBetween(plannedAt, dueAt) > 0 || st === "extended" ? 1 : 0,
      status: row.status || "Pending",
    },
    now
  );
  // the delegation page stores its own delay; trust it when present
  if (done && row.delay_duration != null && !Number.isNaN(Number(row.delay_duration))) {
    item.delayDays = Math.max(0, Number(row.delay_duration));
    item.late = Number(row.delay_duration) > 0;
  }
  return item;
};

/** checklist occurrence (as returned by fetchChecklistTasks) → item. */
export const fromChecklist = (row, now = new Date()) => {
  const ownerId = Number(row.assigned_to) || null;
  if (!ownerId || !row.is_occurrence) return null; // only materialized occurrences have history
  const plannedAt = toDate(row.due_date || row.occurrence_date, { endOfDay: true });
  if (!plannedAt) return null;
  const done = norm(row.status) === "completed";
  return finish(
    {
      key: `checklist:${row.occurrence_id || row.id}`,
      source: "checklist",
      category: "Checklist",
      ownerId,
      ref: `CHK-${row.checklist_task_id || row.id}`,
      label: shortText(row.task_name || row.name),
      assignedAt: toDate(row.due_date || row.occurrence_date),
      plannedTimeText: row.task_time || null,
      company: "",
      system: "",
      plannedAt,
      dueAt: plannedAt,
      doneAt: done ? toDate(row.completed_at) || toDate(row.updated_at) : null,
      raisedAt: plannedAt,
      pending: !done,
      revisions: 0,
      status: row.status || "Pending",
    },
    now
  );
};

/** Shared builder for date-based recurring work (weekly call / MIS task occurrences). */
const fromOccurrence = (source, category, refPrefix, refId) => (row, now = new Date()) => {
  const ownerId = Number(row.assigned_to) || null;
  if (!ownerId) return null;
  if (norm(row.status) === "cancelled") return null;
  const plannedAt = toDate(row.due_date, { endOfDay: true });
  if (!plannedAt) return null;
  const done = norm(row.status) === "completed";
  return finish(
    {
      key: `${source}:${row.id}`,
      source,
      category,
      ownerId,
      ref: row.order_ref || `${refPrefix}-${row[refId] || row.id}`,
      label: shortText(row.task_name),
      assignedAt: toDate(row.due_date),
      company: row.party || "",
      system: "",
      plannedAt,
      dueAt: plannedAt,
      doneAt: done ? toDate(row.completed_at) || toDate(row.updated_at) : null,
      raisedAt: plannedAt,
      pending: !done,
      revisions: 0,
      status: row.status || "Pending",
    },
    now
  );
};

/** weekly_call_occurrences row (as returned by fetchMisSources) → item. */
export const fromWeeklyCall = fromOccurrence("weeklycall", "Weekly Call", "WC", "weekly_call_id");

/** mis_task_occurrences row (as returned by fetchMisSources) → item. */
export const fromMisTask = fromOccurrence("mistask", "MIS Task", "MIS", "mis_task_id");

/**
 * Order-pipeline stage → item. The work belongs to the stage owner (Chetan / Khushi): it is
 * pending for them until the stage is done, and counted as done on their name afterwards.
 *   task      user_tasks      done = handed to a member (assigned_member_1 set)
 *   assign    task_testing    done = a tester is assigned
 *   approval  delivery        done = approval result saved (Done / Not Done)
 *   inform    delivery        done = inform result saved (Done / Not Done)
 */
export const fromStage = ({ stage, ownerId, row }, now = new Date()) => {
  if (!ownerId) return null;
  let category, ref, label, pending, plannedAt, doneAt, assignedAt;
  const eod = (v) => toDate(v, { endOfDay: true });
  if (stage === "task") {
    if (norm(row.status) === "cancelled") return null;
    category = "Task Assigning";
    ref = row.task_no || `TASK-${row.id}`;
    label = shortText(row.description_of_work);
    pending = !row.assigned_member_1;
    plannedAt = eod(row.given_date) || toDate(row.created_at);
    assignedAt = plannedAt;
    doneAt = toDate(row.assigned_at) || toDate(row.updated_at);
  } else if (stage === "assign") {
    category = "Assign Tester";
    ref = row.testing_no || `TASK-${row.task_id}`;
    label = shortText(`${row.tester_type || ""} test · ${row.type_of_product || ""}`.trim());
    pending = !row.tester_id;
    plannedAt = toDate(row.created_at);
    assignedAt = plannedAt;
    doneAt = toDate(row.assigned_at) || toDate(row.updated_at);
  } else if (stage === "approval") {
    category = "Approval For Delivery";
    ref = row.testing_no || `TASK-${row.task_id}`;
    label = shortText(`Approval · ${row.type_of_product || ""}`.trim());
    pending = (row.approval_status || "Pending") === "Pending";
    plannedAt = toDate(row.tested_at) || toDate(row.updated_at) || toDate(row.created_at);
    assignedAt = plannedAt;
    doneAt = toDate(row.approval_checked_at) || toDate(row.updated_at);
  } else if (stage === "inform") {
    category = "Inform To Customer";
    ref = row.testing_no || `TASK-${row.task_id}`;
    label = shortText(`Inform customer · ${row.type_of_product || ""}`.trim());
    pending = (row.inform_status || "Pending") === "Pending";
    plannedAt = toDate(row.approval_checked_at) || toDate(row.updated_at) || toDate(row.created_at);
    assignedAt = plannedAt;
    doneAt = toDate(row.inform_checked_at) || toDate(row.updated_at);
  } else return null;
  if (!plannedAt) return null;
  return finish(
    {
      key: `stage:${stage}:${row.id}`,
      source: "stage",
      category,
      ownerId,
      ref,
      label,
      company: companyOf(row),
      system: row.system?.name || "",
      assignedAt,
      plannedAt,
      doneAt: pending ? null : doneAt,
      raisedAt: plannedAt,
      pending,
      revisions: 0,
      status: pending ? "Pending" : "Done",
    },
    now
  );
};

/** Builds every item from the raw sources. */
export const buildWorkItems = (sources, now = new Date()) => {
  const out = [];
  const push = (fn, rows) => {
    for (const r of rows || []) {
      const it = fn(r, now);
      if (it) out.push(it);
    }
  };
  push(fromMainTask, sources.mainTasks);
  push(fromIssueTask, sources.issueTasks);
  push(fromTesting, sources.testing);
  push(fromDelegation, sources.delegations);
  push(fromChecklist, sources.checklist);
  push(fromWeeklyCall, sources.weeklyCalls);
  push(fromMisTask, sources.misTasks);
  push(fromStage, sources.stages);
  return out;
};

// ─── Counting ───────────────────────────────────────────────────────────────

const emptyCounts = () => ({
  target: 0,
  done: 0,
  late: 0,
  pending: 0,
  allPending: 0,
  upcoming: 0,
  revised: 0,
  issuesRaised: 0,
});

/**
 * Counts one person's items for [from, to] (inclusive local days).
 *   target      items whose planned date is inside the range; an OPEN item planned after today
 *               is not due yet, so it is left out (a finished one stays, even if done early)
 *   done/late   of the target, finished / finished after the planned day
 *   pending     of the target, still open
 *   allPending  every open item planned before now, range ignored (backlog)
 *   upcoming    open items due today (inside the range): the not-yet-overdue part of pending
 *   revised     of the target, items whose due date was moved later
 *   issuesRaised issue / rework tasks created inside the range for this person
 */
export const countItems = (items, from, to, now = new Date()) => {
  const start = toDate(from);
  const end = toDate(to, { endOfDay: true });
  const c = emptyCounts();
  const byCategory = {};
  const todayEnd = endOfDay(now);
  for (const it of items) {
    if (it.pending && it.plannedAt < now) c.allPending += 1;
    const isUpcoming = it.pending && it.plannedAt >= now && it.plannedAt <= todayEnd && it.plannedAt >= start && it.plannedAt <= end;
    if (isUpcoming) c.upcoming += 1;
    if (it.source === "issue" && it.raisedAt && it.raisedAt >= start && it.raisedAt <= end) c.issuesRaised += 1;

    const cat = (byCategory[it.category] ||= emptyCounts());
    if (it.pending && it.plannedAt < now) cat.allPending += 1;
    if (isUpcoming) cat.upcoming += 1;

    if (it.plannedAt < start || it.plannedAt > end) continue;
    if (it.pending && it.plannedAt > todayEnd) continue;
    c.target += 1;
    cat.target += 1;
    if (it.revisions > 0) {
      c.revised += 1;
      cat.revised += 1;
    }
    if (it.pending) {
      c.pending += 1;
      cat.pending += 1;
    } else {
      c.done += 1;
      cat.done += 1;
      if (it.late) {
        c.late += 1;
        cat.late += 1;
      }
    }
  }
  return { ...c, ...percentages(c), byCategory };
};

/**
 * pctDone    finished ÷ target            (null when target = 0 → shown as "—")
 * pctOnTime  on-time ÷ FINISHED work     (null when nothing finished)
 * pctNotDone / pctLate are the "negative" view of the same numbers.
 * reworkPct  issues raised ÷ finished    (quality: how much delivered work bounced back)
 */
export const percentages = (c) => {
  const pctDone = c.target ? Math.round((c.done / c.target) * 100) : null;
  const pctLate = c.done ? Math.round((c.late / c.done) * 100) : null;
  return {
    pctDone,
    pctNotDone: pctDone == null ? null : 100 - pctDone,
    pctLate,
    pctOnTime: pctLate == null ? null : 100 - pctLate,
    reworkPct: c.done ? Math.round((c.issuesRaised / c.done) * 100) : null,
  };
};

/** Items of one person inside the range (for the drill-down), newest planned first. */
export const listItems = (items, from, to, { includeBacklog = false, now = new Date() } = {}) => {
  const start = toDate(from);
  const end = toDate(to, { endOfDay: true });
  return items
    .filter((it) => {
      const inRange = it.plannedAt >= start && it.plannedAt <= end;
      return inRange || (includeBacklog && it.pending && it.plannedAt < now);
    })
    .sort((a, b) => b.plannedAt - a.plannedAt);
};

/** Groups items by owner id. */
export const groupByOwner = (items) => {
  const map = new Map();
  for (const it of items) {
    if (!map.has(it.ownerId)) map.set(it.ownerId, []);
    map.get(it.ownerId).push(it);
  }
  return map;
};

/**
 * Ranking used by Best / Worst performers and the history ranking:
 * % Done ↓, then % On time ↓, then Work done ↓, then Pending ↑, All pending ↑.
 * People with no target are left out.
 */
export const rankRows = (rows) =>
  rows
    .filter((r) => r.target > 0)
    .sort(
      (a, b) =>
        (b.pctDone ?? -1) - (a.pctDone ?? -1) ||
        (b.pctOnTime ?? -1) - (a.pctOnTime ?? -1) ||
        b.done - a.done ||
        a.pending - b.pending ||
        a.allPending - b.allPending
    );

/** Sums rows into the KPI card totals. */
export const totalsOf = (rows) => {
  const t = rows.reduce(
    (acc, r) => {
      acc.target += r.target;
      acc.done += r.done;
      acc.late += r.late;
      acc.pending += r.pending;
      acc.allPending += r.allPending;
      acc.upcoming += r.upcoming;
      acc.revised += r.revised;
      acc.issuesRaised += r.issuesRaised;
      return acc;
    },
    emptyCounts()
  );
  return { ...t, employees: rows.length, ...percentages(t) };
};
