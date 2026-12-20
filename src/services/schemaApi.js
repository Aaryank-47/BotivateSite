// ============================================================================
// schemaApi.js
// Central data-access layer for Botivate v6 Supabase schema
// (users [incl. company accounts], teams, systems, cmp_task, user_tasks)
// ============================================================================
import supabase from "../supabaseClient";
import { requestCountsRefresh } from "../utils/sidebarCounts";
import { safeToISO } from "../utils/dateFormatters";
import { pageAllRows } from "../utils/pageAll";
import {
  getMisTaskCycleInfo,
  firstOccurrenceOnOrAfter,
  toDateStr,
} from "../utils/misTaskSchedule";
import {
  notifyOrderReceived,
  notifyDelegation,
  notifyChecklistAssigned,
} from "./whatsappEvents";

// Clean up any deprecated localStorage task/entity overrides so browser stays strictly synced with Supabase DB
try {
  if (typeof window !== "undefined" && window.localStorage) {
    [
      "botivate_task_overrides_v1",
      "botivate_local_tasks_v1",
      "botivate_task_testing_v1",
      "botivate_orders_v1",
      "botivate_checklist_tasks",
      "botivate_weekly_calls",
      "botivate_checklist_weekly_demo_v1",
    ].forEach((k) => window.localStorage.removeItem(k));
  }
} catch {
  /* ignore */
}

export { notifyOrderReceived } from "./whatsappEvents";

// ---------------------------------------------------------------------------
// Companies = users with role = 'company' (no separate companies table)
// ---------------------------------------------------------------------------
export const fetchCompanies = async () => {
  let { data, error } = await supabase
    .from("users")
    .select("id, name, company_name, username, password, phone, contact_person, account_manager_id")
    .eq("role", "company")
    .eq("is_active", true)
    .order("name", { ascending: true });
  if (error) {
    const fb = await supabase
      .from("users")
      .select("id, name, company_name, username, password, phone, contact_person")
      .eq("role", "company")
      .eq("is_active", true)
      .order("name", { ascending: true });
    if (fb.error) throw fb.error;
    data = fb.data;
  }
  // Deduplicate by company_name: prefer the MAIN (non-Temp@2026) entry per unique name.
  // This prevents duplicate entries in dropdowns when multiple accounts share the same company.
  const seen = new Map(); // normalized name → chosen row
  for (const u of data || []) {
    const label = (u.company_name || u.name || "").trim();
    const key = label.toLowerCase();
    if (!key) continue;
    const existing = seen.get(key);
    // Keep this row if: no entry yet, OR this one has a real password (is the MAIN)
    if (!existing || existing.password === "Temp@2026") {
      seen.set(key, { ...u, _label: label });
    }
  }
  return [...seen.values()]
    .sort((a, b) => a._label.localeCompare(b._label))
    .map((u) => ({
      id: u.id,
      name: u._label,
      username: u.username,
      phone: u.phone || null,
      contact_person: u.contact_person || null,
      account_manager_id: u.account_manager_id || null,
    }));
};

export const fetchUsers = async () => {
  const { data, error } = await supabase
    .from("users")
    .select("id, username, name, role, company_name, is_active")
    .eq("is_active", true)
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

// Roles that can be picked as an assignee / person in forms (company, hod, superadmin excluded).
export const ASSIGNEE_ROLES = ["employee", "admin"];

export const fetchAssignableMembers = async (excludeUserId = null) => {
  const { data, error } = await supabase
    .from("users")
    .select("id, username, name, role")
    .eq("is_active", true)
    .in("role", ASSIGNEE_ROLES)
    .order("name", { ascending: true });
  if (error) throw error;
  const rows = data || [];
  return excludeUserId
    ? rows.filter((u) => String(u.id) !== String(excludeUserId))
    : rows;
};

/**
 * Assignable employees sorted by availability (fewest active tasks as Member 1 first).
 * activeCount = tasks where assigned_member_1 = user and status is Pending / In Progress / On Hold.
 * Free members (activeCount === 0) appear first in the dropdown.
 */
export const fetchAssignableMembersWithLoad = async (excludeUserId = null) => {
  const members = await fetchAssignableMembers(excludeUserId);
  if (!members.length) return [];

  const ids = members.map((m) => m.id);
  const { data: taskRows, error } = await supabase
    .from("user_tasks")
    .select("id, status, assigned_member_1")
    .in("assigned_member_1", ids)
    .in("status", ["Pending", "In Progress", "On Hold"]);
  if (error) throw error;

  const counts = {};
  ids.forEach((id) => {
    counts[id] = 0;
  });
  (taskRows || []).forEach((t) => {
    const uid = Number(t.assigned_member_1);
    if (uid && counts[uid] !== undefined) counts[uid] += 1;
  });

  return members
    .map((m) => ({
      ...m,
      activeCount: counts[m.id] || 0,
      isFree: (counts[m.id] || 0) === 0,
    }))
    .sort((a, b) => {
      if (a.activeCount !== b.activeCount) return a.activeCount - b.activeCount;
      return (a.name || a.username || "").localeCompare(b.name || b.username || "");
    });
};

export const fetchSystems = async (companyId = null) => {
  let query = supabase
    .from("systems")
    .select(
      "id, company_id, name, type_of_system, status_of_system, department_name, website_link, system_username, system_password, dummy_link, dummy_username, dummy_password, description, environment, company:users!systems_company_id_fkey ( id, name, company_name )"
    )
    .order("name", { ascending: true });
  if (companyId) query = query.eq("company_id", companyId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
};

export const fetchTeamsForHod = async (hodId) => {
  const { data, error } = await supabase
    .from("teams")
    .select(`
      id, name, team_type, description, is_active, hod_id,
      team_members ( id, user_id, users ( id, name, username, role, is_active ) )
    `)
    .eq("hod_id", hodId)
    .eq("is_active", true)
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

export const fetchTeamMembers = async (teamId) => {
  const { data, error } = await supabase
    .from("team_members")
    .select("id, user_id, users ( id, name, username, role )")
    .eq("team_id", teamId);
  if (error) throw error;
  return data || [];
};

export const WORK_TYPE_OPTIONS = [
  "Complain Report",
  "Error Received",
  "Existing System Edit & Update",
  "System Dummy",
  "System Actual",
  "Meeting",
];
export const PRIORITY_OPTIONS = ["High", "Medium", "Low"];
export const EMPL_TASK_STATUS_OPTIONS = [
  "Pending", "In Progress", "Completed", "On Hold", "Cancelled",
];
export const USER_TASK_STATUS_OPTIONS = EMPL_TASK_STATUS_OPTIONS;
export const CMP_TASK_STATUS_OPTIONS = ["Open", "Converted", "Closed"];
export const TEAM_TYPE_OPTIONS = [
  "Development", "Support", "QA", "Operations", "Sales", "General",
];
export const USER_ROLE_OPTIONS = [
  "employee", "company", "hod", "admin", "superadmin",
];
export const TAKEN_FROM_SUGGESTIONS = [];

export const fetchTakenFromUsers = async (excludeUserId = null) => {
  const { data, error } = await supabase
    .from("users")
    .select("id, username, name, role")
    .eq("is_active", true)
    .in("role", ASSIGNEE_ROLES)
    .order("name", { ascending: true });
  if (error) throw error;
  const rows = data || [];
  if (!excludeUserId) return rows;
  return rows.filter((u) => String(u.id) !== String(excludeUserId));
};

/**
 * Options for the "Taken From" box: names of admin-role users + every name already stored in
 * user_tasks.taken_from (client-side people typed earlier). One entry per person (case/space-insensitive),
 * sorted A-Z. Returns [{ name }].
 */
export const fetchTakenFromNames = async (excludeUserId = null) => {
  // all admins + only specific employees (Vikas & Deepak)
  const { data: rows, error } = await supabase
    .from("users")
    .select("id, name, username, role")
    .eq("is_active", true)
    .in("role", ["admin", "employee"]);
  if (error) throw error;
  const ALLOWED_EMPLOYEES = ["vikas", "dipak","digendra"];
  const filtered = (rows || []).filter((u) => {
    if (u.role === "admin") return true;
    const nameLower = (u.name || u.username || "").toLowerCase();
    return ALLOWED_EMPLOYEES.some((n) => nameLower.includes(n));
  });
  const users = filtered.filter((u) => !excludeUserId || String(u.id) !== String(excludeUserId));
  const seen = new Map();
  users.map((u) => u.name || u.username).forEach((raw) => {
    const name = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
  });
  return [...seen.values()]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map((name) => ({ name }));
};

/**
 * Name of whoever posted a task. user_tasks.posted_by is plain text (the name);
 * task_subtasks.posted_by is still a user id, joined as posted_by_user.
 */
export const postedByName = (t) => {
  if (t?.posted_by_user?.name) return t.posted_by_user.name;
  const v = typeof t?.posted_by === "string" ? t.posted_by.trim() : "";
  return v && !/^\d+$/.test(v) ? v : "";
};

export const USER_TASKS_SELECT = `
  id, task_no, given_date, posted_by, taken_from, company_id, type_of_work,
  expected_date_to_close, description_of_work, system_id, link_of_system,
  attachment_file, priority, notes, time_required, assigned_member_1, assigned_member_2,
  assigned_by, remarks,
  status, assigned_at, approved_by, approved_at, completed_at, created_at, updated_at,
  company:users!user_tasks_company_id_fkey ( id, name, company_name ),
  systems ( id, name ),
  assigned_member_1_user:users!user_tasks_assigned_member_1_fkey ( id, name, username ),
  assigned_member_2_user:users!user_tasks_assigned_member_2_fkey ( id, name, username ),
  assigned_by_user:users!user_tasks_assigned_by_fkey ( id, name )
`;

// ─── Sub-tasks (task_subtasks) ───────────────────────────────────────────────
// Main tasks live in user_tasks; their rework / issue tasks (TASK-00047-1, ...) live in
// task_subtasks with the same task columns + root_task_id. Ids are shared by both tables
// (one sequence, see migration_task_subtasks.sql), so an id alone tells which table it is in.

/** Same select for task_subtasks: its foreign keys are named task_subtasks_<col>_fkey.
 * Also ensures relation_type and issue_remarks are included if not present in select.
 */
export const subtaskSelect = (select) => {
  let res = select.replaceAll("user_tasks_", "task_subtasks_");
  // task_subtasks has made_by (user id, FK) instead of taken_from (text) -> join it for the name
  res = res.replace(/\btaken_from\b/, "made_by");
  res = `${res}, made_by_user:users!task_subtasks_made_by_fkey ( id, name, username ), posted_by_user:users!task_subtasks_posted_by_fkey ( id, name )`;
  if (!res.includes("relation_type")) {
    res = `relation_type, issue_remarks, ${res}`;
  }
  return res;
};

/** Marks a task_subtasks row so the task screens treat it like the old rework rows. */
export const asSubtask = (row) => ({
  ...row,
  // same field the main tasks use: sub-task's made_by user name
  taken_from: row.made_by_user?.name || row.made_by_user?.username || "",
  is_subtask: true,
  is_testing_issue: row.relation_type === "Testing Issue" || row.is_testing_issue !== false,
  relation_type: row.relation_type || "Testing Issue",
  issue_remarks: row.issue_remarks || null,
});

/**
 * Runs the same query on user_tasks and task_subtasks and returns both lists merged, newest id first.
 * `applyFilters(query)` adds the filters (.eq / .in / ...) to each query.
 */
export const fetchTasksWithSubtasks = async (select, applyFilters = (q) => q) => {
  const [main, subs] = await Promise.all([
    applyFilters(supabase.from("user_tasks").select(select)),
    applyFilters(supabase.from("task_subtasks").select(subtaskSelect(select))),
  ]);
  if (main.error) throw main.error;
  if (subs.error) throw subs.error;
  return [...(main.data || []), ...(subs.data || []).map(asSubtask)].sort((a, b) => b.id - a.id);
};

/**
 * Pages through a Supabase/PostgREST query in chunks of `pageSize` (PostgREST caps a single
 * response at 1000 rows). `buildQuery()` must return a fresh query with deterministic `.order()`.
 */
// pageAllRows (parallel paging) lives in utils/pageAll.js

/** id/name/username of every user, read alongside the main query instead of after it. */
const fetchUserNames = async () => {
  const { data, error } = await pageAllRows(() =>
    supabase.from("users").select("id, name, username").order("id", { ascending: true })
  );
  if (error) throw error;
  return data || [];
};

/**
 * Same as fetchTasksWithSubtasks but pages through every row (PostgREST caps one response at
 * 1000 rows, so a plain query silently drops the rest). `applyFilters` must not set limit/range.
 */
export const fetchAllTasksWithSubtasks = async (select, applyFilters = (q) => q) => {
  const pageAll = async (table, sel) => {
    const { data, error } = await pageAllRows(() =>
      applyFilters(supabase.from(table).select(sel)).order("id", { ascending: true })
    );
    if (error) throw error;
    return data || [];
  };
  const [main, subs] = await Promise.all([
    pageAll("user_tasks", select),
    pageAll("task_subtasks", subtaskSelect(select)),
  ]);
  return [...main, ...subs.map(asSubtask)].sort((a, b) => b.id - a.id);
};

/**
 * Every task (main + sub-tasks) of the Autorocket company, plus an id → user map so the
 * page can resolve posted_by / approved_by / assigned_by to names. A company can have
 * several login rows (e.g. a Temp@2026 duplicate), so all matching company rows are used.
 */
export const fetchAutorocketTasks = async () => {
  const { data: companies, error: cErr } = await supabase
    .from("users")
    .select("id, name, company_name, username")
    .eq("role", "company")
    .or("company_name.ilike.%auto%rocket%,name.ilike.%auto%rocket%,username.ilike.%autorocket%");
  if (cErr) throw cErr;
  const companyIds = (companies || []).map((c) => c.id);
  if (companyIds.length === 0) return { companies: [], tasks: [], users: {} };

  const [tasks, usersRes] = await Promise.all([
    fetchAllTasksWithSubtasks(USER_TASKS_SELECT, (q) => q.in("company_id", companyIds)),
    supabase.from("users").select("id, name, username, role"),
  ]);
  if (usersRes.error) throw usersRes.error;
  const users = {};
  for (const u of usersRes.data || []) users[String(u.id)] = u;
  return { companies, tasks, users };
};

/** "task_subtasks" if the id is a sub-task, else "user_tasks". */
export const taskTableOf = async (id) => {
  const { data, error } = await supabase.from("task_subtasks").select("id").eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? "task_subtasks" : "user_tasks";
};

export const fetchEmplTasks = async ({
  companyId = null, assignedMemberId = null, status = null, limit = 200,
} = {}) => {
  const rows = await fetchTasksWithSubtasks(USER_TASKS_SELECT, (query) => {
    query = query.order("id", { ascending: false }).limit(limit);
    if (companyId) query = query.eq("company_id", companyId);
    if (assignedMemberId) query = query.eq("assigned_member_1", assignedMemberId);
    if (status) query = query.eq("status", status);
    return query;
  });
  return rows.slice(0, limit);
};
export const fetchUserTasks = fetchEmplTasks;

export const createEmplTask = async (payload) => {
  const row = { ...payload };

  // Auto-extend expected_date_to_close past Sundays + holidays so on-time
  // metrics stay fair. Safe to run once at create (do not re-run on updates).
  if (row.expected_date_to_close && row.given_date) {
    try {
      const holidayRows = await fetchHolidays();
      const { extendExpectedDateISO } = await import("../utils/workingDays");
      const extended = extendExpectedDateISO(
        row.given_date,
        row.expected_date_to_close,
        holidayRows
      );
      if (extended) row.expected_date_to_close = extended;
    } catch (e) {
      console.warn("createEmplTask holiday extend skipped:", e);
    }
  }

  const { data, error } = await supabase.from("user_tasks").insert([row]).select(USER_TASKS_SELECT);
  if (error) throw error;
  return data?.[0];
};
export const createUserTask = createEmplTask;

export const updateEmplTask = async (id, payload) => {
  const table = await taskTableOf(id);
  const select = table === "task_subtasks" ? subtaskSelect(USER_TASKS_SELECT) : USER_TASKS_SELECT;
  const { data, error } = await supabase.from(table).update(payload).eq("id", id).select(select);
  if (error) throw error;
  return table === "task_subtasks" && data?.[0] ? asSubtask(data[0]) : data?.[0];
};
export const updateUserTask = updateEmplTask;

/**
 * Forward task: active owner (Member 1) → Member 2 (or explicit nextMemberId).
 * Pending only lists assigned_member_1, so the task moves queues on forward.
 * Previous owner is kept on assigned_member_2.
 */
export const forwardEmplTask = async (taskId, optsOrCurrentUserId = {}, maybeNextMemberId) => {
  let nextMemberId = null;
  let byUserId = null;
  let requireOwner = false;
  let currentUserId = null;

  if (
    optsOrCurrentUserId !== null &&
    typeof optsOrCurrentUserId === "object" &&
    !Array.isArray(optsOrCurrentUserId)
  ) {
    nextMemberId = optsOrCurrentUserId.nextMemberId ?? null;
    byUserId = optsOrCurrentUserId.byUserId ?? null;
    requireOwner = !!optsOrCurrentUserId.requireOwner;
    currentUserId = optsOrCurrentUserId.currentUserId ?? null;
  } else {
    // legacy: forwardEmplTask(taskId, currentUserId, nextMemberId)
    currentUserId = optsOrCurrentUserId;
    nextMemberId = maybeNextMemberId ?? null;
    requireOwner = true;
    byUserId = currentUserId;
  }

  const table = await taskTableOf(taskId);
  const { data: task, error: fetchErr } = await supabase
    .from(table)
    .select("id, status, assigned_member_1, assigned_member_2, remarks")
    .eq("id", taskId)
    .single();
  if (fetchErr) throw fetchErr;
  if (!task) throw new Error("Task not found.");

  const st = (task.status || "").toLowerCase();
  if (st === "completed" || st === "cancelled") {
    throw new Error("Cannot forward a completed or cancelled task.");
  }

  const owner = task.assigned_member_1 ? Number(task.assigned_member_1) : null;
  const backup = task.assigned_member_2 ? Number(task.assigned_member_2) : null;
  const target = nextMemberId ? Number(nextMemberId) : backup;
  if (!target) {
    throw new Error(
      "No Member 2 assigned. Set Assign Member 2 first, or pick who to forward to."
    );
  }
  if (owner && Number(target) === Number(owner)) {
    throw new Error("Already owned by this member.");
  }
  if (requireOwner) {
    if (!currentUserId || Number(currentUserId) !== Number(owner)) {
      throw new Error("Only the current owner (Member 1) can forward this task.");
    }
  }

  const stamp = new Date().toISOString();
  const prevLines = task.remarks ? String(task.remarks).split("\n") : [];
  const forwardCount = prevLines.filter((l) => /forward/i.test(l)).length + 1;

  // Look up user names for cleaner, human-readable remarks
  let ownerName = owner ? `#${owner}` : "?";
  let targetName = target ? `#${target}` : "?";
  let byUserName = byUserId ? `#${byUserId}` : "";

  try {
    const idsToLookup = [owner, target, byUserId].filter(Boolean).map(Number);
    if (idsToLookup.length > 0) {
      const { data: userRows } = await supabase
        .from("users")
        .select("id, name, username")
        .in("id", idsToLookup);
      if (userRows?.length) {
        const map = new Map(userRows.map((u) => [u.id, u.name || u.username]));
        if (owner && map.has(owner)) ownerName = map.get(owner);
        if (target && map.has(target)) targetName = map.get(target);
        if (byUserId && map.has(Number(byUserId))) byUserName = map.get(Number(byUserId));
      }
    }
  } catch (lookupErr) {
    console.warn("User lookup for forward log failed:", lookupErr);
  }

  const line = `Forwarded #${forwardCount} (${stamp.slice(0, 10)}${
    byUserName ? ` by ${byUserName}` : ""
  }): ${ownerName} → ${targetName}`;
  const remarks = task.remarks ? `${String(task.remarks)}\n${line}` : line;

  const { data, error } = await supabase
    .from(table)
    .update({
      assigned_member_1: target,
      assigned_member_2: owner,
      assigned_at: stamp,
      assigned_by: byUserId ? Number(byUserId) : null,
      status: "In Progress",
      remarks,
      updated_at: stamp,
    })
    .eq("id", taskId)
    .select(table === "task_subtasks" ? subtaskSelect(USER_TASKS_SELECT) : USER_TASKS_SELECT);
  if (error) throw error;
  if (!data?.length) throw new Error("Forward failed.");
  return table === "task_subtasks" ? asSubtask(data[0]) : data[0];
};
export const forwardUserTask = forwardEmplTask;

const CMP_TASK_SELECT = `
  id, task_name, description, company_id, system_id, posted_by,
  assigned_member_id, assigned_by, priority, status, created_at,
  link_of_system, attachment_file, notes, remarks, time_required,
  given_date, expected_date_to_close,
  converted_task_id,
  company:users!cmp_task_company_id_fkey ( id, name, company_name ),
  systems ( id, name ),
  posted_by_user:users!cmp_task_posted_by_fkey ( id, name ),
  assigned_member:users!cmp_task_assigned_member_id_fkey ( id, name ),
  assigned_by_user:users!cmp_task_assigned_by_fkey ( id, name ),
  converted_task:user_tasks!cmp_task_converted_task_id_fkey ( id, task_no, status )
`;

export const fetchCmpTasks = async ({ companyId = null, status = null, limit = 200 } = {}) => {
  let query = supabase.from("cmp_task").select(CMP_TASK_SELECT)
    .order("id", { ascending: false }).limit(limit);
  if (companyId) query = query.eq("company_id", companyId);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
};

export const createCmpTask = async (payload) => {
  const row = { ...payload };

  // Auto-extend expected_date_to_close past Sundays + holidays (same as createEmplTask)
  if (row.expected_date_to_close && row.given_date) {
    try {
      const holidayRows = await fetchHolidays();
      const { extendExpectedDateISO } = await import("../utils/workingDays");
      const extended = extendExpectedDateISO(
        row.given_date,
        row.expected_date_to_close,
        holidayRows
      );
      if (extended) row.expected_date_to_close = extended;
    } catch (e) {
      console.warn("createCmpTask holiday extend skipped:", e);
    }
  }

  const { data, error } = await supabase.from("cmp_task").insert([row]).select(CMP_TASK_SELECT);
  if (error) throw error;
  return data?.[0];
};

export const updateCmpTask = async (id, payload) => {
  const { data, error } = await supabase.from("cmp_task").update(payload).eq("id", id).select(CMP_TASK_SELECT);
  if (error) throw error;
  return data?.[0];
};


/**
 * Developer Stage core action:
 * Convert an Open company ticket (cmp_task) into an internal user_tasks row.
 *
 * - Creates user_tasks (optionally assigned to member_1)
 * - Marks cmp_task status = Converted and stores converted_task_id
 * - On link failure, rolls back the created user_task
 */
export const convertCmpTaskToUserTask = async ({
  cmpTask,
  typeOfWork,
  expectedDateToClose,
  takenFromUserId,
  assignedMember1Id = null,
  assignedMember2Id = null,
  assignedByUserId = null,
  remarks = null,
  timeRequired = null,
}) => {
  if (!cmpTask?.id) throw new Error("Missing company ticket.");
  if (!typeOfWork) throw new Error("Type of work is required.");
  if (!expectedDateToClose) throw new Error("Expected date to close is required.");
  if (!takenFromUserId) throw new Error("Taken From (person) is required.");
  if (!assignedByUserId) throw new Error("Converter user id is required.");
  if (Number(assignedByUserId) === Number(takenFromUserId)) {
    throw new Error("Posted By (you) and Taken From must be different people.");
  }

  const desc =
    [cmpTask.task_name, cmpTask.description].filter(Boolean).join(" — ") ||
    cmpTask.task_name ||
    "Converted company ticket";

  const member1 = assignedMember1Id ? Number(assignedMember1Id) : null;
  const now = new Date().toISOString();

  // user_tasks.taken_from stores the person's NAME (text), not a user id
  const { data: takenFromRow, error: takenFromErr } = await supabase
    .from("users").select("name, username").eq("id", Number(takenFromUserId)).maybeSingle();
  if (takenFromErr) throw takenFromErr;
  const takenFromName = takenFromRow?.name || takenFromRow?.username;
  if (!takenFromName) throw new Error("Taken From person not found.");
  // user_tasks.posted_by is plain text (the converter's name)
  const { data: converterRow } = await supabase
    .from("users").select("name, username").eq("id", Number(assignedByUserId)).maybeSingle();
  const postedByText = converterRow?.name || converterRow?.username || String(assignedByUserId);

  // expected_date_to_close is auto-extended inside createEmplTask (Sundays + holidays)
  const userTaskPayload = {
    given_date: now,
    posted_by: postedByText,
    taken_from: takenFromName,
    company_id: Number(cmpTask.company_id),
    type_of_work: typeOfWork,
    expected_date_to_close: safeToISO(expectedDateToClose, now),
    description_of_work: desc,
    system_id: cmpTask.system_id ? Number(cmpTask.system_id) : null,
    link_of_system: cmpTask.link_of_system || null,
    attachment_file: cmpTask.attachment_file || null,
    priority: cmpTask.priority || "Medium",
    notes: cmpTask.notes || null,
    time_required: timeRequired ? safeToISO(timeRequired) : null,
    assigned_member_1: member1,
    assigned_member_2: assignedMember2Id ? Number(assignedMember2Id) : null,
    assigned_by: member1 ? Number(assignedByUserId) : null,
    assigned_at: member1 ? now : null,
    remarks: remarks || cmpTask.remarks || null,
    status: member1 ? "In Progress" : "Pending",
  };

  const created = await createUserTask(userTaskPayload);
  if (!created?.id) throw new Error("Failed to create internal task.");

  try {
    const updated = await updateCmpTask(cmpTask.id, {
      status: "Converted",
      assigned_member_id: member1,
      assigned_by: Number(assignedByUserId),
      converted_task_id: created.id,
      remarks: remarks || cmpTask.remarks || null,
      time_required: timeRequired ? new Date(timeRequired).toISOString() : cmpTask.time_required,
    });
    return { userTask: created, cmpTask: updated };
  } catch (err) {
    // Best-effort rollback so we do not leave an orphan user_task
    try {
      await supabase.from("user_tasks").delete().eq("id", created.id);
    } catch (_) {
      /* ignore */
    }
    throw err;
  }
};

export const uploadAttachment = async (file) => {
  if (!file) return "";
  const fileName = `TASK-${Date.now()}-${file.name}`;
  const { error: uploadError } = await supabase.storage.from("attachment_file").upload(fileName, file);
  if (uploadError) throw uploadError;
  const { data: urlData } = supabase.storage.from("attachment_file").getPublicUrl(fileName);
  return urlData?.publicUrl || "";
};

// ---------------------------------------------------------------------------
// User Access (superadmin) — full CRUD on public.users
// ---------------------------------------------------------------------------
export const SIDEBAR_PAGE_OPTIONS = [
  { key: "my-profile", label: "My Profile" },
  { key: "dashboard", label: "Dashboard" },
  { key: "assign-task", label: "Assign Task / Generate Ticket" },
  { key: "tasks-table", label: "Tasks Table" },
  { key: "pending-tasks", label: "Pending Tasks" },
  { key: "completed-tasks", label: "Completed Tasks" },
  { key: "order-list", label: "Order List" },
  { key: "assign-tester", label: "Assign Tester" },
  { key: "tester", label: "Tester" },
  { key: "approval-delivery", label: "Approval For Delivery" },
  { key: "inform-customer", label: "Inform to Customer" },
  { key: "system-approvals", label: "New System Approval" },
  { key: "troubleshoot", label: "Troubleshoot" },
  { key: "ai-helper", label: "AI System Consultant" },
  { key: "reports", label: "Reports" },
  { key: "checklist-assign", label: "Checklist & Delegation — Assign Task" },
  { key: "checklist-pending", label: "Checklist & Delegation — Pending Task" },
  { key: "pc-page", label: "PC Page" },
  { key: "meeting", label: "Meeting (Training & SOP)" },
  { key: "holidays", label: "Holidays" },
  { key: "autorocket-tasks", label: "Autorocket Tasks" },
  { key: "mis-dashboard", label: "MIS Dashboard" },
  { key: "leave-approvals", label: "Leave Approvals" },
  { key: "company-systems", label: "My Systems (Company)" },
  { key: "company-tasks", label: "Task Overview (Company)" },
  { key: "company-profile", label: "Company Profile" },
  { key: "add-user", label: "Add User (Settings)" },
  { key: "add-company", label: "Add Company (Settings)" },
];


export const fetchAllUsersForAdmin = async () => {
  const { data, error } = await supabase
    .from("users")
    .select(
      "id, username, password, name, role, company_name, permission, is_active, created_at, updated_at"
    )
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

export const createAppUser = async (payload) => {
  const row = {
    username: String(payload.username || "").trim(),
    password: String(payload.password || ""),
    name: String(payload.name || "").trim(),
    role: payload.role || "employee",
    company_name:
      payload.role === "company"
        ? String(payload.company_name || payload.name || "").trim()
        : null,
    permission: payload.permission || {},
    is_active: payload.is_active !== false,
  };
  if (!row.username) throw new Error("Username is required.");
  if (!row.password) throw new Error("Password is required.");
  if (!row.name) throw new Error("Name is required.");
  if (row.role === "company" && !row.company_name) {
    throw new Error("Company name is required for company accounts.");
  }

  const { data, error } = await supabase
    .from("users")
    .insert([row])
    .select(
      "id, username, password, name, role, company_name, permission, is_active, created_at, updated_at"
    )
    .single();
  if (error) throw error;
  return data;
};

export const updateAppUser = async (id, payload) => {
  if (!id) throw new Error("User id is required.");
  const row = {};
  if (payload.username !== undefined) row.username = String(payload.username).trim();
  if (payload.password !== undefined && payload.password !== "") {
    row.password = String(payload.password);
  }
  if (payload.name !== undefined) row.name = String(payload.name).trim();
  if (payload.role !== undefined) row.role = payload.role;
  if (payload.company_name !== undefined || payload.role !== undefined) {
    const role = payload.role;
    if (role === "company") {
      row.company_name = String(
        payload.company_name || payload.name || ""
      ).trim();
    } else if (role && role !== "company") {
      row.company_name = null;
    } else if (payload.company_name !== undefined) {
      row.company_name = payload.company_name
        ? String(payload.company_name).trim()
        : null;
    }
  }
  if (payload.permission !== undefined) row.permission = payload.permission;
  if (payload.is_active !== undefined) row.is_active = !!payload.is_active;

  const { data, error } = await supabase
    .from("users")
    .update(row)
    .eq("id", id)
    .select(
      "id, username, password, name, role, company_name, permission, is_active, created_at, updated_at"
    )
    .single();
  if (error) throw error;
  return data;
};

export const setUserActive = async (id, isActive) => {
  const { data, error } = await supabase
    .from("users")
    .update({ is_active: !!isActive })
    .eq("id", id)
    .select("id, is_active")
    .single();
  if (error) throw error;
  return data;
};

// ---------------------------------------------------------------------------
// Settings > Add User / Add Company — accounts with profile details.
// Needs migration_user_company_details.sql (phone, email, department, company info columns).
// ---------------------------------------------------------------------------
const ACCOUNT_TEXT_FIELDS = [
  "phone", "email", "department", "contact_person",
  "address", "city", "state", "gst_number", "website", "industry",
];

const accountRow = (p) => {
  const row = {};
  if (p.username !== undefined) row.username = String(p.username).trim();
  if (p.password) row.password = String(p.password);
  if (p.name !== undefined) row.name = String(p.name).trim();
  if (p.role !== undefined) row.role = p.role;
  if (p.role === "company") row.company_name = String(p.company_name || p.name || "").trim();
  else if (p.role) row.company_name = null;
  if (p.permission !== undefined) row.permission = p.permission;
  if (p.is_active !== undefined) row.is_active = !!p.is_active;
  // department_id FK (preferred) + department text (backward compat)
  if (p.department_id !== undefined) row.department_id = p.department_id ? Number(p.department_id) : null;
  if (p.account_manager_id !== undefined) {
    row.account_manager_id = p.account_manager_id ? Number(p.account_manager_id) : null;
  }
  ACCOUNT_TEXT_FIELDS.forEach((f) => {
    if (p[f] !== undefined) row[f] = String(p[f] ?? "").trim() || null;
  });
  return row;
};

export const fetchAccounts = async (roles) => {
  const { data, error } = await supabase
    .from("users")
    .select("*, dept:departments!department_id(id, name)")
    .in("role", roles)
    .order("name", { ascending: true });
  if (error) {
    // fallback: schema cache may not have column yet — plain select
    const fb = await supabase.from("users").select("*").in("role", roles).order("name", { ascending: true });
    if (fb.error) throw fb.error;
    return fb.data || [];
  }
  return data || [];
};

export const createAccount = async (payload) => {
  const row = accountRow(payload);
  if (row.account_manager_id === null) delete row.account_manager_id;
  if (!row.username) throw new Error("Username is required.");
  if (!row.password) throw new Error("Password is required.");
  if (!row.name) throw new Error("Name is required.");
  const { data, error } = await supabase.from("users").insert([row]).select("*").single();
  if (error) throw error;
  return data;
};

export const updateAccount = async (id, payload) => {
  if (!id) throw new Error("User id is required.");
  const row = accountRow(payload);
  let { data, error } = await supabase
    .from("users")
    .update(row)
    .eq("id", id)
    .select("*")
    .single();
  if (error && row.account_manager_id === null && /account_manager_id/i.test(error.message || "")) {
    delete row.account_manager_id;
    const fb = await supabase.from("users").update(row).eq("id", id).select("*").single();
    if (fb.error) throw fb.error;
    return fb.data;
  }
  if (error) throw error;
  return data;
};

// ---------------------------------------------------------------------------
// Holidays — admin/superadmin calendar; Sundays always off in app logic
// ---------------------------------------------------------------------------
export const fetchHolidays = async () => {
  const { data, error } = await supabase
    .from("holidays")
    .select(
      "id, holiday_date, name, description, is_recurring, created_by, created_at, updated_at"
    )
    .order("holiday_date", { ascending: true });
  if (error) throw error;
  return data || [];
};

export const createHoliday = async (payload) => {
  const holidayDate = payload.holiday_date || payload.date;
  if (!holidayDate) throw new Error("Holiday date is required.");
  const name = String(payload.name || "").trim();
  if (!name) throw new Error("Holiday name is required.");

  const row = {
    holiday_date: String(holidayDate).slice(0, 10),
    name,
    description: payload.description ? String(payload.description).trim() : null,
    is_recurring: !!payload.is_recurring,
    created_by: payload.created_by ? Number(payload.created_by) : null,
  };

  const { data, error } = await supabase
    .from("holidays")
    .insert([row])
    .select(
      "id, holiday_date, name, description, is_recurring, created_by, created_at, updated_at"
    )
    .single();
  if (error) throw error;
  return data;
};

export const updateHoliday = async (id, payload) => {
  if (!id) throw new Error("Holiday id is required.");
  const row = {};
  if (payload.holiday_date !== undefined || payload.date !== undefined) {
    row.holiday_date = String(payload.holiday_date || payload.date).slice(0, 10);
  }
  if (payload.name !== undefined) row.name = String(payload.name).trim();
  if (payload.description !== undefined) {
    row.description = payload.description
      ? String(payload.description).trim()
      : null;
  }
  if (payload.is_recurring !== undefined) row.is_recurring = !!payload.is_recurring;

  const { data, error } = await supabase
    .from("holidays")
    .update(row)
    .eq("id", id)
    .select(
      "id, holiday_date, name, description, is_recurring, created_by, created_at, updated_at"
    )
    .single();
  if (error) throw error;
  return data;
};

export const deleteHoliday = async (id) => {
  if (!id) throw new Error("Holiday id is required.");
  const { error } = await supabase.from("holidays").delete().eq("id", id);
  if (error) throw error;
  return true;
};

/**
 * After a holiday is added/updated, push expected_date_to_close for open tasks
 * whose window includes that holiday so on-time metrics stay fair.
 * Returns number of tasks updated.
 */
export const extendOpenTasksForHoliday = async (holidayRow, allHolidayRows = null) => {
  if (!holidayRow?.holiday_date) return 0;

  const holidays = allHolidayRows || (await fetchHolidays());

  const { data: tasks, error } = await supabase
    .from("user_tasks")
    .select("id, given_date, expected_date_to_close, status")
    .not("status", "in", '("Completed","Cancelled")');
  if (error) throw error;
  if (!tasks?.length) return 0;

  const {
    holidayAffectsWindow,
    extendExpectedDateISO,
  } = await import("../utils/workingDays");

  let updated = 0;

  for (const task of tasks) {
    if (!task.given_date || !task.expected_date_to_close) continue;
    if (!holidayAffectsWindow(
      holidayRow.holiday_date,
      task.given_date,
      task.expected_date_to_close,
      !!holidayRow.is_recurring
    )) {
      continue;
    }

    // Fully recompute expected close so Sundays + all holidays are compensated
    // and the final date lands on a working day (matches createEmplTask behaviour).
    const iso = extendExpectedDateISO(
      task.given_date,
      task.expected_date_to_close,
      holidays
    );
    if (!iso) continue;

    // Only write if the date actually moved forward
    const prev = String(task.expected_date_to_close).slice(0, 10);
    const next = String(iso).slice(0, 10);
    if (next <= prev) continue;

    const { error: upErr } = await supabase
      .from("user_tasks")
      .update({ expected_date_to_close: iso })
      .eq("id", task.id);
    if (!upErr) updated++;
  }

  // Also shift open occurrences (MIS, Checklist, Weekly Calls) off this holiday
  try {
    const { data: occRes, error: occErr } = await supabase.rpc(
      "extend_occurrences_for_holiday",
      {
        p_holiday_date: String(holidayRow.holiday_date).slice(0, 10),
        p_is_recurring: !!holidayRow.is_recurring,
      }
    );
    if (!occErr && occRes && typeof occRes === "object") {
      updated +=
        Number(occRes.mis || 0) +
        Number(occRes.checklist || 0) +
        Number(occRes.weekly_calls || 0);
    }
  } catch (e) {
    console.warn("Occurrence holiday extension skipped:", e?.message || e);
  }

  return updated;
};

// ─── Delegated Tasks ─────────────────────────────────────────────────────────

export const fetchDelegationUsers = async () => {
  const { data, error } = await supabase
    .from("users")
    .select("id, name, username, role, is_active")
    .eq("is_active", true)
    .in("role", ASSIGNEE_ROLES)
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

export const fetchDelegationAdminUsers = async () => {
  const { data, error } = await supabase
    .from("users")
    .select("id, name, username, role, is_active")
    .eq("role", "admin")
    .is("is_active", true)
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

function daysBetween(fromDate, toDate) {
  if (!fromDate || !toDate) return null;
  const a = new Date(String(fromDate).slice(0, 10) + "T00:00:00");
  const b = new Date(String(toDate).slice(0, 10) + "T00:00:00");
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export const fetchDelegatedTasks = async () => {
  let { data, error } = await pageAllRows(() =>
    supabase
      .from("delegated_tasks")
      .select(
        `
      *,
      assignee:users!delegated_tasks_assigned_to_fkey ( id, name, username ),
      assigner:users!delegated_tasks_assigned_by_fkey ( id, name, username )
    `
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
  );

  if (error) {
    const fallback = await pageAllRows(() =>
      supabase
        .from("delegated_tasks")
        .select(
          `
        id,
        serial_number,
        task_details,
        assigned_to,
        assigned_by,
        target_date,
        planned_date,
        actual_date,
        delay_duration,
        status,
        remarks,
        new_target_date,
        created_at,
        updated_at,
        assignee:users!delegated_tasks_assigned_to_fkey ( id, name, username ),
        assigner:users!delegated_tasks_assigned_by_fkey ( id, name, username )
      `
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
    );
    if (fallback.error) throw fallback.error;
    data = fallback.data;
  }
  return data || [];
};

export const DELEGATION_CATEGORIES = [
  "Autorocket",
  "HR",
  "Employee",
  "Party",
  "Service",
  "MIS",
  "Admin",
  "Management",
];

const isMissingColumnError = (error, column) =>
  !!error &&
  (error.code === "PGRST204" ||
    error.code === "42703" ||
    error.message?.includes("schema cache") ||
    (column && error.message?.includes(column)));

export const createDelegatedTask = async ({
  task_details,
  assigned_to,
  assigned_by,
  target_date,
  target_time,
  category,
  system_id,
}) => {
  if (!task_details || !String(task_details).trim()) {
    throw new Error("Task details are required.");
  }
  if (!assigned_to) throw new Error("Please select a person.");
  if (!assigned_by) throw new Error("Assigner is missing.");
  if (!target_date) throw new Error("Target date is required.");

  // Planned date auto = target date on assign
  const planned_date = target_date;
  const timeVal = target_time ? String(target_time).trim() : null;
  const categoryVal = category ? String(category).trim() : null;

  const base = {
    task_details: String(task_details).trim(),
    assigned_to: Number(assigned_to),
    assigned_by: Number(assigned_by),
    target_date,
    planned_date,
    status: "Pending",
  };

  // Try with the optional columns first; if the DB doesn't have a column yet,
  // drop it and keep its value inside task_details as a [Tag: value] marker
  // (DelegationTasks reads these markers back and hides them from the text).
  let useTime = !!timeVal;
  let useCategory = !!categoryVal;
  let useSystem = system_id != null && system_id !== "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const extraTags = [];
    if (timeVal && !useTime) extraTags.push(`[Target Time: ${timeVal}]`);
    if (categoryVal && !useCategory) extraTags.push(`[Category: ${categoryVal}]`);
    const payload = {
      ...base,
      task_details: extraTags.length
        ? `${base.task_details}\n${extraTags.join(" ")}`
        : base.task_details,
      ...(useTime ? { target_time: timeVal } : {}),
      ...(useCategory ? { category: categoryVal } : {}),
      ...(useSystem ? { system_id: Number(system_id) } : {}),
    };

    const { data, error } = await supabase
      .from("delegated_tasks")
      .insert([payload])
      .select()
      .single();

    if (!error) {
      notifyDelegation(data);
      return data;
    }
    // system_id column comes from migration_pc_systems.sql; save without it until that runs
    if (useSystem && isMissingColumnError(error, "system_id")) {
      useSystem = false;
      continue;
    }
    if (useCategory && isMissingColumnError(error, "category")) {
      useCategory = false;
      continue;
    }
    if (useTime && isMissingColumnError(error, "target_time")) {
      useTime = false;
      continue;
    }
    throw error;
  }
  throw new Error("Could not create delegated task.");
};

/** Complete task: sets actual_date (done), delay = actual - planned, status, remarks */
export const completeDelegatedTask = async (id, remarks = "", plannedDate = null) => {
  if (!id) throw new Error("Task id is required.");
  const actual = new Date().toISOString().slice(0, 10);
  let delay = null;
  if (plannedDate) {
    delay = daysBetween(plannedDate, actual);
  } else {
    // fetch planned if not passed
    const { data: row } = await supabase
      .from("delegated_tasks")
      .select("planned_date")
      .eq("id", id)
      .single();
    if (row?.planned_date) delay = daysBetween(row.planned_date, actual);
  }
  const { data, error } = await supabase
    .from("delegated_tasks")
    .update({
      status: "Completed",
      remarks: remarks ? String(remarks).trim() : null,
      actual_date: actual,
      delay_duration: delay,
    })
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
};

/** Extend: new_target_date + remarks (reason); status Extended; planned can stay original */
export const extendDelegatedTask = async (
  id,
  new_target_date,
  remarks,
  new_target_time = null
) => {
  if (!id) throw new Error("Task id is required.");
  if (!new_target_date) throw new Error("New target date is required.");
  if (!remarks || !String(remarks).trim()) {
    throw new Error("Remarks / reason is required when extending.");
  }
  const timeVal = new_target_time ? String(new_target_time).trim() : null;
  const patch = {
    status: "Extended",
    new_target_date,
    target_date: new_target_date,
    remarks: String(remarks).trim(),
    ...(timeVal ? { target_time: timeVal, new_target_time: timeVal } : {}),
  };

  let { data, error } = await supabase
    .from("delegated_tasks")
    .update(patch)
    .eq("id", id)
    .select()
    .single();

  if (
    error &&
    (error.message?.includes("target_time") ||
      error.code === "PGRST204" ||
      error.message?.includes("schema cache"))
  ) {
    const cleanRemarks = timeVal
      ? `${String(remarks).trim()} [New Target Time: ${timeVal}]`
      : String(remarks).trim();
    const fallbackRes = await supabase
      .from("delegated_tasks")
      .update({
        status: "Extended",
        new_target_date,
        target_date: new_target_date,
        remarks: cleanRemarks,
      })
      .eq("id", id)
      .select()
      .single();
    if (fallbackRes.error) throw fallbackRes.error;
    return fallbackRes.data;
  }

  if (error) throw error;
  return data;
};

// ─── Occurrence Sync Helper (Checklist / Weekly Calls / MIS Tasks) ──────────

let _lastOccurrenceSyncAt = 0;
let _inflightOccurrenceSync = null;

export const syncTaskOccurrences = async (force = false) => {
  const now = Date.now();
  if (!force && now - _lastOccurrenceSyncAt < 60_000) return;
  if (_inflightOccurrenceSync) return _inflightOccurrenceSync;

  _inflightOccurrenceSync = (async () => {
    try {
      const { error } = await supabase.rpc("sync_all_task_occurrences", {
        p_backfill_from: null,
      });
      if (!error) _lastOccurrenceSyncAt = Date.now();
    } catch (e) {
      console.warn("sync_all_task_occurrences skipped:", e?.message || e);
    } finally {
      _inflightOccurrenceSync = null;
    }
  })();

  return _inflightOccurrenceSync;
};

// ─── Checklist Tasks ─────────────────────────────────────────────────────────

export const createChecklistTask = async (payload) => {
  const taskDate = payload.task_date || payload.date || null;
  const taskTime = payload.task_time || payload.time || null;

  const base = {
    assigned_by: payload.assigned_by ? Number(payload.assigned_by) : null,
    assigned_to: payload.assigned_to ? Number(payload.assigned_to) : null,
    name: payload.name,
    task_name: payload.task_name,
    task_category: payload.task_category,
    task_type: payload.task_type,
    description: payload.description || "",
    days: payload.days || [],
    status: "Pending",
  };

  const systemId = payload.system_id != null && payload.system_id !== "" ? Number(payload.system_id) : null;
  const withDateTime = {
    ...base,
    ...(taskDate ? { task_date: taskDate } : {}),
    ...(taskTime ? { task_time: taskTime } : {}),
    ...(systemId ? { system_id: systemId } : {}),
  };

  let { data, error } = await supabase
    .from("checklist_tasks")
    .insert([withDateTime])
    .select()
    .single();

  // system_id column comes from migration_pc_systems.sql; save without it until that runs
  if (error && systemId && isMissingColumnError(error, "system_id")) {
    const { system_id: _drop, ...noSystem } = withDateTime;
    ({ data, error } = await supabase
      .from("checklist_tasks")
      .insert([noSystem])
      .select()
      .single());
  }

  // If Supabase reports columns don't exist yet in the schema cache,
  // fall back to saving base fields and preserving date/time in description
  if (
    error &&
    (error.message?.includes("task_date") ||
      error.message?.includes("task_time") ||
      error.code === "PGRST204" ||
      error.message?.includes("schema cache"))
  ) {
    const dateTimeNote = [
      taskDate ? `Date: ${taskDate}` : null,
      taskTime ? `Time: ${taskTime}` : null,
    ]
      .filter(Boolean)
      .join(" | ");

    const fallbackPayload = {
      ...base,
      description: base.description
        ? `${base.description}\n[Scheduled: ${dateTimeNote}]`
        : `[Scheduled: ${dateTimeNote}]`,
    };

    const fallbackRes = await supabase
      .from("checklist_tasks")
      .insert([fallbackPayload])
      .select()
      .single();

    if (fallbackRes.error) throw fallbackRes.error;
    await syncTaskOccurrences(true);
    notifyChecklistAssigned({ ...payload, ...fallbackRes.data });
    return fallbackRes.data;
  }

  if (error) throw error;
  await syncTaskOccurrences(true);
  notifyChecklistAssigned({ ...payload, ...data });
  return data;
};

export const fetchChecklistTasks = async ({ includeInactiveCompleted = false } = {}) => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  // Primary path: materialized checklist_occurrences (preserves all missed & completed dates)
  try {
    await syncTaskOccurrences();
    // occurrences and user names are read at the same time (names used to wait for the rows)
    const [{ data: occRows, error: occErr }, usersData] = await Promise.all([
      pageAllRows(() =>
        supabase
          .from("checklist_occurrences")
          .select(
            `
        *,
        checklist:checklist_tasks!checklist_task_id(*)
      `
          )
          .order("due_date", { ascending: true })
          .order("id", { ascending: true })
      ),
      fetchUserNames().catch(() => []),
    ]);

    if (!occErr && Array.isArray(occRows)) {
      const userMap = new Map((usersData || []).map((u) => [Number(u.id), u]));

      return occRows
        .filter((o) => {
          if (o.checklist && o.checklist.is_active !== false) return true;
          return (
            includeInactiveCompleted &&
            String(o.status || "").toLowerCase() === "completed"
          );
        })
        .map((o) => {
          const tpl = o.checklist || {};
          const assignedTo = o.assigned_to ?? tpl.assigned_to ?? null;
          const u = assignedTo != null ? userMap.get(Number(assignedTo)) : null;
          const dueStr = o.due_date ? String(o.due_date).slice(0, 10) : null;
          return {
            ...tpl,
            id: o.id,
            occurrence_id: o.id,
            checklist_task_id: o.checklist_task_id,
            assigned_to: assignedTo,
            doer_name: u?.name || u?.username || tpl.name,
            status: o.status || "Pending",
            remarks: o.remarks,
            proof_url: o.proof_url,
            scheduled_for_date: o.scheduled_for_date,
            due_date: dueStr,
            occurrence_date: dueStr,
            is_today: dueStr === todayStr,
            is_occurrence: true,
            actual_date: o.completed_at,
            completed_at: o.completed_at,
            updated_at: o.updated_at,
            created_at: o.created_at,
          };
        });
    }
  } catch (occLoadErr) {
    console.warn("checklist_occurrences fallback:", occLoadErr?.message);
  }

  // Fallback for local/legacy mode
  let list = [];
  try {
    const { data, error } = await supabase.rpc("get_checklist_scheduled");
    if (error) throw error;
    list = data || [];
  } catch (rpcErr) {
    console.warn("get_checklist_scheduled RPC fallback:", rpcErr?.message);
    const { data: tblData, error: tblErr } = await supabase
      .from("checklist_tasks")
      .select("*")
      .order("created_at", { ascending: false });
    if (tblErr) throw tblErr;
    list = tblData || [];
  }

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowStr = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
  const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const todayDayName = DAY_NAMES[now.getDay()];
  const tomorrowDayName = DAY_NAMES[tomorrow.getDay()];

  const result = [];
  list.forEach((r) => {
    const id = r.id || r.checklist_task_id;
    if (r.occurrence_date) {
      const d = String(r.occurrence_date).slice(0, 10);
      if (d === todayStr || d === tomorrowStr) {
        result.push({
          ...r,
          id,
          checklist_task_id: r.checklist_task_id || id,
          is_today: d === todayStr,
        });
      }
      return;
    }

    const days = Array.isArray(r.days) ? r.days.map((x) => String(x).trim().toLowerCase()) : [];
    if (days.includes(todayDayName)) {
      result.push({
        ...r,
        id,
        checklist_task_id: r.checklist_task_id || id,
        occurrence_date: todayStr,
        is_today: true,
      });
    }
    if (days.includes(tomorrowDayName)) {
      result.push({
        ...r,
        id,
        checklist_task_id: r.checklist_task_id || id,
        occurrence_date: tomorrowStr,
        is_today: false,
      });
    }
  });

  return result;
};

export const updateChecklistTask = async (id, { status, remarks, proof_url } = {}) => {
  const nextStatus = status || "Pending";
  const nowIso = new Date().toISOString();
  const occPatch = {
    status: nextStatus,
    remarks: remarks ? String(remarks).trim() : null,
    completed_at: nextStatus.toLowerCase() === "completed" ? nowIso : null,
    updated_at: nowIso,
    ...(proof_url !== undefined ? { proof_url } : {}),
  };

  const { data: occData, error: occErr } = await supabase
    .from("checklist_occurrences")
    .update(occPatch)
    .eq("id", id)
    .select()
    .maybeSingle();

  if (!occErr && occData) {
    return occData;
  }

  // Fallback for legacy/local mode
  const patch = {
    status: nextStatus,
    remarks: remarks ? String(remarks).trim() : null,
    updated_at: nowIso,
  };
  const { data, error } = await supabase
    .from("checklist_tasks")
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
};

// ─── Weekly Calls ────────────────────────────────────────────────────────────

export const createWeeklyCall = async (payload) => {
  const callingTime = payload.calling_time || payload.time || null;
  const base = {
    party_name: payload.party_name,
    responsible_person: payload.responsible_person,
    responsible_phone: payload.responsible_phone,
    calling_person_name: payload.calling_person_name,
    task_description: payload.task_description || "",
    calling_days: payload.calling_days || [],
    assigned_by: payload.assigned_by ? Number(payload.assigned_by) : null,
    status: "Pending",
  };

  const withTime = {
    ...base,
    ...(callingTime ? { calling_time: callingTime } : {}),
  };

  let { data, error } = await supabase
    .from("weekly_calls")
    .insert([withTime])
    .select()
    .single();

  if (
    error &&
    (error.message?.includes("calling_time") ||
      error.code === "PGRST204" ||
      error.message?.includes("schema cache"))
  ) {
    const fallbackPayload = {
      ...base,
      task_description: callingTime
        ? `${base.task_description ? base.task_description + "\n" : ""}[Calling Time: ${callingTime}]`
        : base.task_description,
    };
    const fallbackRes = await supabase
      .from("weekly_calls")
      .insert([fallbackPayload])
      .select()
      .single();
    if (fallbackRes.error) throw fallbackRes.error;
    await syncTaskOccurrences(true);
    return fallbackRes.data;
  }

  if (error) throw error;
  await syncTaskOccurrences(true);
  return data;
};

export const fetchWeeklyCalls = async ({ includeInactiveCompleted = false } = {}) => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  // Primary path: materialized weekly_call_occurrences (preserves past missed & completed weeks)
  try {
    await syncTaskOccurrences();
    const [{ data: occRows, error: occErr }, allUserNames] = await Promise.all([
      pageAllRows(() =>
        supabase
          .from("weekly_call_occurrences")
          .select(
            `
        *,
        weekly_call:weekly_calls!weekly_call_id(*)
      `
          )
          .order("due_date", { ascending: true })
          .order("id", { ascending: true })
      ),
      fetchUserNames().catch(() => null),
    ]);

    if (!occErr && Array.isArray(occRows)) {
      // An occurrence handed to someone else (e.g. leave task transfer) carries its own
      // calling_person_id: show that person's name, so the original caller's name match
      // no longer picks it up.
      const overriddenIds = [
        ...new Set(
          occRows
            .filter(
              (o) =>
                o.calling_person_id != null &&
                String(o.calling_person_id) !== String(o.weekly_call?.calling_person_id ?? "")
            )
            .map((o) => o.calling_person_id)
        ),
      ];
      let callerById = new Map();
      if (overriddenIds.length) {
        let cu = allUserNames;
        if (!cu) {
          ({ data: cu } = await supabase
            .from("users")
            .select("id, name, username")
            .in("id", overriddenIds));
        }
        callerById = new Map((cu || []).map((u) => [String(u.id), u.name || u.username]));
      }
      return occRows
        .filter((o) => {
          if (o.weekly_call && o.weekly_call.is_active !== false) return true;
          return (
            includeInactiveCompleted &&
            String(o.status || "").toLowerCase() === "completed"
          );
        })
        .map((o) => {
          const tpl = o.weekly_call || {};
          const dueStr = o.due_date ? String(o.due_date).slice(0, 10) : null;
          return {
            ...tpl,
            id: o.id,
            occurrence_id: o.id,
            weekly_call_id: o.weekly_call_id,
            calling_person_id: o.calling_person_id ?? tpl.calling_person_id ?? null,
            calling_person_name:
              (o.calling_person_id != null && callerById.get(String(o.calling_person_id))) ||
              tpl.calling_person_name,
            status: o.status || "Pending",
            has_issue: o.has_issue,
            customer_said: o.customer_said,
            remarks: o.remarks,
            proof_url: o.proof_url,
            scheduled_for_date: o.scheduled_for_date,
            due_date: dueStr,
            occurrence_date: dueStr,
            scheduled_date: dueStr,
            is_today: dueStr === todayStr,
            is_occurrence: true,
            actual_date: o.completed_at,
            completed_at: o.completed_at,
            updated_at: o.updated_at,
            created_at: o.created_at,
          };
        });
    }
  } catch (occLoadErr) {
    console.warn("weekly_call_occurrences fallback:", occLoadErr?.message);
  }

  // Try the RPC fallback; if it doesn't exist or fails, fallback to direct query
  const rpcRes = await supabase.rpc("get_weekly_calls_scheduled");
  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
    return rpcRes.data;
  }

  // Fallback: query table directly and expand calling_days into per-day rows for the current week
  const { data: rows, error: tblErr } = await supabase
    .from("weekly_calls")
    .select("*")
    .order("created_at", { ascending: false });
  if (tblErr) throw tblErr;
  if (!rows || rows.length === 0) return [];

  const DAY_MAP = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
  now.setHours(0, 0, 0, 0);
  const dow = now.getDay();
  const diffMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(now);
  monday.setDate(now.getDate() - diffMon);

  const expanded = [];
  rows.forEach((row) => {
    const days = Array.isArray(row.calling_days) ? row.calling_days : [];
    if (days.length === 0) {
      expanded.push({ ...row, occurrence_date: null, is_today: false });
      return;
    }
    days.forEach((dayName) => {
      const targetIdx = DAY_MAP[String(dayName).toLowerCase()];
      if (targetIdx == null) return;
      let diff = targetIdx - 1;
      if (diff < 0) diff += 7;
      const occDate = new Date(monday);
      occDate.setDate(monday.getDate() + diff);
      const dateStr = `${occDate.getFullYear()}-${pad(occDate.getMonth() + 1)}-${pad(occDate.getDate())}`;
      const isToday = occDate.getTime() === now.getTime();
      expanded.push({ ...row, occurrence_date: dateStr, is_today: isToday });
    });
  });

  return expanded;
};

export const updateWeeklyCall = async (
  id,
  { has_issue, customer_said, remarks, proof_url, status } = {}
) => {
  const finalStatus = status || (has_issue ? "Issue" : "Completed");
  const nowIso = new Date().toISOString();
  const occPatch = {
    has_issue: has_issue ?? null,
    customer_said: customer_said ? String(customer_said).trim() : null,
    remarks: remarks ? String(remarks).trim() : null,
    proof_url: proof_url || null,
    status: finalStatus,
    completed_at: finalStatus.toLowerCase() === "completed" ? nowIso : null,
    updated_at: nowIso,
  };

  const { data: occData, error: occErr } = await supabase
    .from("weekly_call_occurrences")
    .update(occPatch)
    .eq("id", id)
    .select()
    .maybeSingle();

  if (!occErr && occData) {
    return occData;
  }

  const patch = {
    has_issue: has_issue ?? null,
    customer_said: customer_said ? String(customer_said).trim() : null,
    proof_url: proof_url || null,
    status: finalStatus,
    updated_at: nowIso,
  };
  const { data, error } = await supabase
    .from("weekly_calls")
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
};

// ─── Orders (Order System) ───────────────────────────────────────────────────

async function fetchCompanyManagerLookup() {
  let { data: usersData, error } = await supabase
    .from("users")
    .select("id, name, username, role, company_name, account_manager_id");
  if (error) {
    const fb = await supabase
      .from("users")
      .select("id, name, username, role, company_name");
    usersData = fb.data || [];
  }
  const userById = new Map((usersData || []).map((u) => [Number(u.id), u]));
  const companyByParty = new Map();
  for (const u of usersData || []) {
    if (u.role !== "company") continue;
    const keys = [u.company_name, u.name]
      .map((v) => String(v || "").trim().toLowerCase())
      .filter(Boolean);
    for (const k of keys) {
      if (
        !companyByParty.has(k) ||
        (u.account_manager_id && !companyByParty.get(k).account_manager_id)
      ) {
        companyByParty.set(k, u);
      }
    }
  }
  return { usersData: usersData || [], userById, companyByParty };
}

export const fetchOrders = async () => {
  // orders and the manager lookup are read at the same time
  const lookupP = fetchCompanyManagerLookup().then(
    (v) => ({ v }),
    (e) => ({ e })
  );
  const { data: orders, error } = await supabase
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = orders || [];
  if (rows.length === 0) return [];

  try {
    const lookup = await lookupP;
    if (lookup.e) throw lookup.e;
    const { userById, companyByParty } = lookup.v;
    return rows.map((o) => {
      const key = String(o.party_name || "").trim().toLowerCase();
      const comp = companyByParty.get(key);
      const mgrId = comp?.account_manager_id || o.mis_id || o.staff_id || null;
      const mgr = mgrId ? userById.get(Number(mgrId)) : null;
      const managerSummary = mgr
        ? { id: mgr.id, name: mgr.name, username: mgr.username }
        : null;
      return {
        ...o,
        company_id: comp?.id || null,
        account_manager_id: mgrId ? Number(mgrId) : null,
        account_manager: managerSummary,
        mis: managerSummary,
      };
    });
  } catch (e) {
    console.warn("Could not enrich orders with account manager:", e);
    return rows;
  }
};

export const createOrder = async (payload) => {
  const assignedManagerId =
    payload.account_manager_id ?? payload.mis_id ?? payload.staff_id ?? null;
  const row = {
    party_name: payload.party_name,
    type_of_work: payload.type_of_work || "Project",
    start_date: payload.start_date || null,
    end_date: payload.end_date || null,
    value_of_order:
      payload.value_of_order === "" || payload.value_of_order == null
        ? null
        : Number(payload.value_of_order),
    payment_type: payload.payment_type || null,
    nda_required: !!payload.nda_required,
    nda_attachment_url: payload.nda_attachment_url || null,
    quotation_number: payload.quotation_number || null,
    quotation_attachment_url: payload.quotation_attachment_url || null,
    status: payload.status || "Submitted",
    remarks: payload.remarks || null,
    created_by: payload.created_by || null,
  };

  const { data, error } = await supabase
    .from("orders")
    .insert([row])
    .select()
    .single();
  if (error) throw error;

  // Auto-assign existing defined MIS tasks to this new order if an Account Manager is linked
  if (data?.id && assignedManagerId) {
    try {
      const assignedMis = Number(assignedManagerId);
      const { data: templates } = await supabase
        .from("mis_tasks")
        .select("task_name, description, day_name");
      if (templates && templates.length > 0) {
        const seen = new Set();
        const unique = [];
        for (const t of templates) {
          const key = `${t.task_name}:::${t.day_name}`;
          if (!seen.has(key)) {
            seen.add(key);
            unique.push(t);
          }
        }
        const newRows = unique.map((t) => ({
          order_id: data.id,
          assigned_user_id: assignedMis,
          task_name: t.task_name,
          description: t.description,
          day_name: t.day_name,
          start_date: toDateStr(firstOccurrenceOnOrAfter(new Date(), t.day_name)),
          status: "Pending",
          created_by: data.created_by,
        }));
        await supabase.from("mis_tasks").insert(newRows);
        await syncTaskOccurrences(true);
      }
    } catch (e) {
      console.warn("Auto-populating MIS tasks for new order failed:", e);
    }
  }

  // Order Received WhatsApp template not yet approved by Meta — re-enable once the template is live.
  // if (!payload.skipNotify) notifyOrderReceived(data);
  return data;
};

// ─── MIS Tasks ───────────────────────────────────────────────────────────────

const runOrderMISTasksSync = async () => {
  try {
    // 1. Resolve each order's Account Manager from its company row (users.account_manager_id)
    const [{ data: allOrders }, { companyByParty }] = await Promise.all([
      pageAllRows(() => supabase.from("orders").select("*").order("id", { ascending: true })),
      fetchCompanyManagerLookup(),
    ]);

    const activeOrders = (allOrders || [])
      .map((o) => {
        const key = String(o.party_name || "").trim().toLowerCase();
        const comp = companyByParty.get(key);
        const mgrId = comp?.account_manager_id || o.mis_id || o.staff_id || null;
        return mgrId ? { ...o, mis_id: Number(mgrId) } : null;
      })
      .filter(Boolean);

    if (activeOrders.length === 0) return;

    // 2. Fetch all existing MIS tasks
    const { data: existingTasks } = await supabase
      .from("mis_tasks")
      .select("id, order_id, assigned_user_id, task_name, description, day_name, status");

    const allTasks = existingTasks || [];

    // Distinct templates
    const templates = [];
    const templateKeys = new Set();
    for (const t of allTasks) {
      if (!t.task_name) continue;
      const key = `${t.task_name.trim().toLowerCase()}:::${(t.day_name || "").toLowerCase()}`;
      if (!templateKeys.has(key)) {
        templateKeys.add(key);
        templates.push({
          task_name: t.task_name.trim(),
          description: t.description,
          day_name: t.day_name || "Monday",
        });
      }
    }

    if (templates.length === 0) return;

    // 3. For each active order, ensure each template exists
    const toInsert = [];
    for (const ord of activeOrders) {
      const ordMisId = Number(ord.mis_id);
      if (!ordMisId) continue;

      for (const tpl of templates) {
        const hasTask = allTasks.some(
          (t) =>
            Number(t.order_id) === Number(ord.id) &&
            t.task_name.trim().toLowerCase() === tpl.task_name.toLowerCase() &&
            (t.day_name || "").toLowerCase() === tpl.day_name.toLowerCase()
        );

        if (!hasTask) {
          toInsert.push({
            order_id: ord.id,
            assigned_user_id: ordMisId,
            task_name: tpl.task_name,
            description: tpl.description,
            day_name: tpl.day_name,
            start_date: toDateStr(firstOccurrenceOnOrAfter(new Date(), tpl.day_name)),
            status: "Pending",
          });
        }
      }
    }

    // Auto-takeover: If an order's mis_id changed, sync assigned_user_id on tasks & open occurrences
    for (const ord of activeOrders) {
      const ordMisId = Number(ord.mis_id);
      const mismatched = allTasks.filter(
        (t) => Number(t.order_id) === Number(ord.id) && Number(t.assigned_user_id) !== ordMisId
      );
      for (const m of mismatched) {
        await supabase.from("mis_tasks").update({ assigned_user_id: ordMisId }).eq("id", m.id);
        try {
          await supabase
            .from("mis_task_occurrences")
            .update({ assigned_user_id: ordMisId })
            .eq("mis_task_id", m.id)
            .neq("status", "Completed");
        } catch {
          /* ignore if table not present */
        }
      }
    }

    // If an existing task has order_id IS NULL and assigned_user_id matching an order's mis_id, link it!
    const unlinkedTasks = allTasks.filter((t) => !t.order_id && t.assigned_user_id);
    for (const ut of unlinkedTasks) {
      const matchedOrd = activeOrders.find((o) => Number(o.mis_id) === Number(ut.assigned_user_id));
      if (matchedOrd) {
        await supabase.from("mis_tasks").update({ order_id: matchedOrd.id }).eq("id", ut.id);
      }
    }

    if (toInsert.length > 0) {
      await supabase.from("mis_tasks").insert(toInsert);
      await syncTaskOccurrences(true);
    }

    // Keep template rows — they are valid tasks awaiting assignment.
  } catch (err) {
    console.warn("Auto-sync of MIS tasks across orders failed:", err);
  }
};

// Every MIS page load used to re-read all orders + MIS tasks to look for missing rows.
// Now: at most once a minute, and concurrent callers share one run (force skips the minute wait).
let _lastMisSyncAt = 0;
let _inflightMisSync = null;
export const ensureOrderMISTasksSynced = (force = false) => {
  if (_inflightMisSync) return _inflightMisSync;
  if (!force && Date.now() - _lastMisSyncAt < 60_000) return Promise.resolve();
  _inflightMisSync = runOrderMISTasksSync().finally(() => {
    _lastMisSyncAt = Date.now();
    _inflightMisSync = null;
  });
  return _inflightMisSync;
};

export const fetchMISTasks = async ({
  userId = null,
  username = null,
  userRole = "admin",
  selectedAssignedUserId = "all",
  orderId = null,
  page = null,
  pageSize = null,
  skipSync = false,
} = {}) => {
  const role = (userRole || "").toLowerCase();
  const isAdmin = role === "admin" || role === "superadmin" || role === "hod";
  const paginated = page != null && pageSize != null;

  // Auto-sync missing tasks across all orders — run non-blocking so the
  // page can render immediately. Any new rows will show on the next load.
  if (!skipSync) {
    ensureOrderMISTasksSynced().catch((e) =>
      console.warn("MIS auto-sync failed:", e)
    );
  }

  let resolvedUserId = userId ? Number(userId) : null;
  if (!resolvedUserId && username) {
    try {
      const { data: u } = await supabase
        .from("users")
        .select("id")
        .eq("username", username)
        .maybeSingle();
      if (u?.id) resolvedUserId = u.id;
    } catch {
      /* ignore lookup failure */
    }
  }

  // Lookup company -> account_manager_id associations and orders
  let userOrderIds = [];
  let userOrdersMap = new Map();
  let lookupUsersById = new Map();
  let companiesByManager = new Map();
  let managedCompanies = [];
  let allOrders = [];

  try {
    const [{ data: ordRows }, { usersData, userById, companyByParty }] = await Promise.all([
      pageAllRows(() => supabase.from("orders").select("*").order("id", { ascending: true })),
      fetchCompanyManagerLookup(),
    ]);
    allOrders = ordRows || [];
    lookupUsersById = userById;

    for (const u of usersData) {
      if (u.role === "company" && u.account_manager_id) {
        const mId = Number(u.account_manager_id);
        if (!companiesByManager.has(mId)) companiesByManager.set(mId, []);
        companiesByManager.get(mId).push(u);
      }
    }

    if (resolvedUserId) {
      managedCompanies = companiesByManager.get(resolvedUserId) || [];
      if (!isAdmin) {
        for (const o of allOrders) {
          const key = String(o.party_name || "").trim().toLowerCase();
          const comp = companyByParty.get(key);
          const mgrId = comp?.account_manager_id || o.mis_id || o.staff_id || null;
          if (Number(mgrId) === resolvedUserId) {
            userOrderIds.push(o.id);
            userOrdersMap.set(o.id, o);
          }
        }
      }
    }
  } catch (_) {}

  const isAccountManager = managedCompanies.length > 0 || userOrderIds.length > 0;
  const selectedMgrId =
    isAdmin && selectedAssignedUserId && selectedAssignedUserId !== "all"
      ? Number(selectedAssignedUserId)
      : null;
  const selectedIsAccountManager =
    selectedMgrId != null && (companiesByManager.get(selectedMgrId)?.length || 0) > 0;

  const applyScope = (q) => {
    if (orderId) q = q.eq("order_id", Number(orderId));
    if (isAdmin) {
      if (selectedMgrId != null) {
        q = selectedIsAccountManager
          ? q.or(`assigned_user_id.eq.${selectedMgrId},and(order_id.is.null,assigned_user_id.is.null)`)
          : q.eq("assigned_user_id", selectedMgrId);
      }
    } else if (resolvedUserId) {
      const parts = [`assigned_user_id.eq.${resolvedUserId}`];
      if (userOrderIds.length > 0) parts.push(`order_id.in.(${userOrderIds.join(",")})`);
      if (isAccountManager) parts.push(`and(order_id.is.null,assigned_user_id.is.null)`);
      q = parts.length === 1 ? q.eq("assigned_user_id", resolvedUserId) : q.or(parts.join(","));
    }
    if (paginated) {
      const from = page * pageSize;
      const to = from + pageSize - 1;
      q = q.range(from, to);
    }
    return q;
  };

  let query = applyScope(
    supabase
      .from("mis_tasks")
      .select(
        `
      *,
      order:orders!order_id(id, serial_number, party_name),
      assigned_user:users!assigned_user_id(id, name, username)
    `,
        paginated ? { count: "exact" } : undefined
      )
      .order("created_at", { ascending: false })
  );

  let { data, error, count: totalCount } = await query;

  // Fallback if PostgREST schema cache / foreign key syntax differs
  if (error) {
    try {
      const plainQuery = applyScope(
        supabase
          .from("mis_tasks")
          .select("*", paginated ? { count: "exact" } : undefined)
          .order("created_at", { ascending: false })
      );
      const res = await plainQuery;
      if (res.error) return paginated ? { rows: [], count: 0 } : [];
      data = res.data || [];
      totalCount = res.count ?? totalCount;
    } catch {
      return paginated ? { rows: [], count: 0 } : [];
    }
  }

  data = data || [];

  // Manual join / enrichment if order or assigned_user is missing
  if (data.length > 0) {
    const missingOrderIds = [
      ...new Set(data.filter((t) => t.order_id && !t.order).map((t) => t.order_id)),
    ];
    const missingUserIds = [
      ...new Set(
        data.filter((t) => t.assigned_user_id && !t.assigned_user).map((t) => t.assigned_user_id)
      ),
    ];

    const [ordersRes, usersRes] = await Promise.all([
      missingOrderIds.length
        ? supabase.from("orders").select("id, serial_number, party_name").in("id", missingOrderIds)
        : { data: [] },
      missingUserIds.length
        ? supabase.from("users").select("id, name, username").in("id", missingUserIds)
        : { data: [] },
    ]);

    const orderMap = new Map((ordersRes.data || []).map((o) => [o.id, o]));
    const userMap = new Map((usersRes.data || []).map((u) => [u.id, u]));
    const associatedManagersList = Array.from(companiesByManager.keys())
      .map((id) => lookupUsersById.get(id))
      .filter(Boolean)
      .map((u) => ({ id: u.id, name: u.name, username: u.username }));

    data = data.map((t) => {
      let order = t.order || orderMap.get(t.order_id) || (t.order_id ? userOrdersMap.get(t.order_id) : null);
      let assigned_user = t.assigned_user || userMap.get(t.assigned_user_id) || lookupUsersById.get(Number(t.assigned_user_id)) || null;
      const isTemplate = !t.order_id && !t.assigned_user_id;

      // If task has no order attached, but user has an assigned order, attach user's primary assigned order
      if (!isAdmin && resolvedUserId && !order && userOrdersMap.size > 0) {
        order = userOrdersMap.values().next().value || null;
      }

      let managed_companies = [];
      if (!isAdmin && resolvedUserId && isAccountManager) {
        if (isTemplate && !assigned_user) {
          const u = lookupUsersById.get(resolvedUserId);
          if (u) assigned_user = { id: u.id, name: u.name, username: u.username };
        }
        managed_companies = managedCompanies.map((c) => c.company_name || c.name).filter(Boolean);
      } else if (isAdmin && isTemplate) {
        if (selectedMgrId != null && selectedIsAccountManager) {
          const u = lookupUsersById.get(selectedMgrId);
          if (u && !assigned_user) assigned_user = { id: u.id, name: u.name, username: u.username };
          managed_companies = (companiesByManager.get(selectedMgrId) || [])
            .map((c) => c.company_name || c.name)
            .filter(Boolean);
        }
      }

      return {
        ...t,
        order,
        assigned_user,
        managed_companies,
        _associatedManagers: isTemplate ? associatedManagersList : [],
      };
    });
  }

  // Final fallback filter in memory for non-admin: include assigned tasks, managed orders,
  // and template MIS tasks when the user is an associated Account Manager.
  if (!isAdmin && resolvedUserId) {
    data = data.filter((t) => {
      const matchesUser = Number(t.assigned_user_id) === resolvedUserId;
      const matchesOrder = t.order_id && userOrderIds.map(Number).includes(Number(t.order_id));
      const matchesManagerTemplate = isAccountManager && !t.order_id && !t.assigned_user_id;
      return matchesUser || matchesOrder || matchesManagerTemplate;
    });
  }

  // Show all tasks from mis_tasks table — including template rows with no order/assignee yet.
  // Apply weekly checklist cycle info: tasks completed in an earlier week roll over to Pending
  // for their next week, while uncompleted tasks stay Pending from their original week's date.
  const rolloverUpdates = [];
  data = data.map((t) => {
    const cycle = getMisTaskCycleInfo(t);
    if (cycle.needsRollover && t.id) {
      rolloverUpdates.push({
        id: t.id,
        start_date: cycle.nextRolloverStartDateStr,
      });
    }
    return {
      ...t,
      status: cycle.status,
      start_date: cycle.needsRollover ? cycle.nextRolloverStartDateStr : t.start_date,
      remarks: cycle.needsRollover ? null : t.remarks,
      due_date: cycle.scheduledDateStr,
      _cycle: cycle,
    };
  });

  if (rolloverUpdates.length > 0) {
    const nowIso = new Date().toISOString();
    Promise.all(
      rolloverUpdates.map((u) =>
        supabase
          .from("mis_tasks")
          .update({
            status: "Pending",
            start_date: u.start_date,
            remarks: null,
            updated_at: nowIso,
          })
          .eq("id", u.id)
      )
    ).catch((e) => console.warn("MIS weekly rollover sync failed:", e));
  }

  if (paginated) {
    return { rows: data, count: totalCount ?? data.length };
  }
  return data;
};

export const fetchMISOccurrences = async ({
  userId = null,
  username = null,
  userRole = "admin",
  selectedAssignedUserId = "all",
  orderId = null,
  skipSync = false,
  includeInactiveCompleted = false,
} = {}) => {
  const role = (userRole || "").toLowerCase();
  const isAdmin = role === "admin" || role === "superadmin" || role === "hod";

  if (!skipSync) {
    ensureOrderMISTasksSynced().catch((e) =>
      console.warn("MIS auto-sync failed:", e)
    );
  }

  // the occurrence sync runs while the user / order lookups below load (it used to wait for them)
  const occurrenceSyncP = syncTaskOccurrences();

  let resolvedUserId = userId ? Number(userId) : null;
  if (!resolvedUserId && username) {
    try {
      const { data: u } = await supabase
        .from("users")
        .select("id")
        .eq("username", username)
        .maybeSingle();
      if (u?.id) resolvedUserId = u.id;
    } catch {
      /* ignore lookup failure */
    }
  }

  let userOrderIds = [];
  let userOrdersMap = new Map();
  let lookupUsersById = new Map();
  let companiesByManager = new Map();
  let managedCompanies = [];

  try {
    const [{ data: ordRows }, { usersData, userById, companyByParty }] = await Promise.all([
      pageAllRows(() => supabase.from("orders").select("*").order("id", { ascending: true })),
      fetchCompanyManagerLookup(),
    ]);
    lookupUsersById = userById;

    for (const u of usersData) {
      if (u.role === "company" && u.account_manager_id) {
        const mId = Number(u.account_manager_id);
        if (!companiesByManager.has(mId)) companiesByManager.set(mId, []);
        companiesByManager.get(mId).push(u);
      }
    }

    if (resolvedUserId) {
      managedCompanies = companiesByManager.get(resolvedUserId) || [];
      if (!isAdmin) {
        for (const o of ordRows || []) {
          const key = String(o.party_name || "").trim().toLowerCase();
          const comp = companyByParty.get(key);
          const mgrId = comp?.account_manager_id || o.mis_id || o.staff_id || null;
          if (Number(mgrId) === resolvedUserId) {
            userOrderIds.push(o.id);
            userOrdersMap.set(o.id, o);
          }
        }
      }
    }
  } catch {
    /* ignore lookup failure */
  }

  const selectedMgrId =
    isAdmin && selectedAssignedUserId && selectedAssignedUserId !== "all"
      ? Number(selectedAssignedUserId)
      : null;

  try {
    await occurrenceSyncP;

    const buildOccQuery = (withJoins = true) => {
      let q = supabase
        .from("mis_task_occurrences")
        .select(
          withJoins
            ? `
        *,
        mis_task:mis_tasks!mis_task_id(*),
        order:orders!order_id(id, serial_number, party_name),
        assigned_user:users!assigned_user_id(id, name, username)
      `
            : "*"
        )
        .order("due_date", { ascending: true })
        .order("id", { ascending: true });

      if (orderId) q = q.eq("order_id", Number(orderId));
      if (isAdmin && selectedMgrId != null) {
        q = q.eq("assigned_user_id", selectedMgrId);
      } else if (!isAdmin && resolvedUserId) {
        // General MIS tasks have one row per person (owner_user_id), so a person
        // only ever sees rows assigned to them, plus their orders' rows.
        const parts = [`assigned_user_id.eq.${resolvedUserId}`];
        if (userOrderIds.length > 0) parts.push(`order_id.in.(${userOrderIds.join(",")})`);
        q = parts.length === 1 ? q.eq("assigned_user_id", resolvedUserId) : q.or(parts.join(","));
      }
      return q;
    };

    let { data: occRows, error: occErr } = await pageAllRows(() => buildOccQuery(true));
    if (occErr) {
      const plain = await pageAllRows(() => buildOccQuery(false));
      if (!plain.error) {
        occRows = plain.data;
        occErr = null;
      }
    }

    if (!occErr && Array.isArray(occRows) && occRows.length === 0 && !skipSync) {
      await ensureOrderMISTasksSynced(true);
      await syncTaskOccurrences(true);
      const retry = await pageAllRows(() => buildOccQuery(true));
      if (!retry.error && Array.isArray(retry.data)) {
        occRows = retry.data;
      } else if (retry.error) {
        const plainRetry = await pageAllRows(() => buildOccQuery(false));
        if (!plainRetry.error && Array.isArray(plainRetry.data)) {
          occRows = plainRetry.data;
        }
      }
    }

    if (!occErr && Array.isArray(occRows) && occRows.length > 0) {
      // Manual enrichment if plain query fallback was used
      const missingTplIds = [
        ...new Set(occRows.filter((o) => o.mis_task_id && !o.mis_task).map((o) => o.mis_task_id)),
      ];
      const missingOrderIds = [
        ...new Set(occRows.filter((o) => o.order_id && !o.order).map((o) => o.order_id)),
      ];
      const [tplRes, ordRes] = await Promise.all([
        missingTplIds.length
          ? supabase.from("mis_tasks").select("*").in("id", missingTplIds)
          : { data: [] },
        missingOrderIds.length
          ? supabase.from("orders").select("id, serial_number, party_name").in("id", missingOrderIds)
          : { data: [] },
      ]);
      const tplMap = new Map((tplRes.data || []).map((t) => [Number(t.id), t]));
      const ordMap = new Map((ordRes.data || []).map((o) => [Number(o.id), o]));

      const associatedManagersList = Array.from(companiesByManager.keys())
        .map((id) => lookupUsersById.get(id))
        .filter(Boolean)
        .map((u) => ({ id: u.id, name: u.name, username: u.username }));

      let mapped = occRows
        .filter((o) => {
          const tpl = o.mis_task || tplMap.get(Number(o.mis_task_id));
          if (!tpl || tpl.is_active !== false) return true;
          return (
            includeInactiveCompleted &&
            String(o.status || "").toLowerCase() === "completed"
          );
        })
        .map((o) => {
          const tpl = o.mis_task || tplMap.get(Number(o.mis_task_id)) || {};
          const effOrderId = o.order_id ?? tpl.order_id ?? null;
          const effUserId = o.assigned_user_id ?? tpl.assigned_user_id ?? null;
          let order =
            o.order ||
            (effOrderId ? ordMap.get(Number(effOrderId)) || userOrdersMap.get(effOrderId) : null) ||
            null;
          let assigned_user =
            o.assigned_user ||
            (effUserId ? lookupUsersById.get(Number(effUserId)) : null) ||
            null;
          if (!isAdmin && resolvedUserId && !order && userOrdersMap.size > 0) {
            order = userOrdersMap.values().next().value || null;
          }
          const isTemplate = !effOrderId && !effUserId;
          // owner = the MIS person whose companies this row is for; it stays put
          // when leave / handover moves assigned_user_id to someone else.
          const ownerId = o.owner_user_id ?? null;
          const ownerCompanies = ownerId
            ? companiesByManager.get(Number(ownerId)) || []
            : !isAdmin && resolvedUserId
            ? managedCompanies
            : [];
          const managed_companies = effOrderId
            ? []
            : ownerCompanies.map((c) => c.company_name || c.name).filter(Boolean);
          const dueStr = o.due_date ? String(o.due_date).slice(0, 10) : null;
          const baseRow = {
            ...tpl,
            id: o.id,
            occurrence_id: o.id,
            mis_task_id: o.mis_task_id,
            order_id: effOrderId,
            assigned_user_id: effUserId,
            owner_user_id: ownerId,
            owner_user: ownerId ? lookupUsersById.get(Number(ownerId)) || null : null,
            // set when this one date was handed to someone other than its owner / the template's assignee
            _occ_reassigned:
              o.assigned_user_id != null &&
              String(o.assigned_user_id) !== String(ownerId ?? tpl.assigned_user_id ?? ""),
            order,
            assigned_user,
            managed_companies,
            _associatedManagers: isTemplate ? associatedManagersList : [],
            scheduled_for_date: o.scheduled_for_date,
            due_date: dueStr,
            status: o.status || "Pending",
            remarks: o.remarks,
            completed_at: o.completed_at,
            last_completed_at: o.completed_at,
            completed_by: o.completed_by,
            is_occurrence: true,
            created_at: o.created_at,
            updated_at: o.updated_at,
          };
          return {
            ...baseRow,
            _cycle: getMisTaskCycleInfo(baseRow),
          };
        });

      if (!isAdmin && resolvedUserId) {
        mapped = mapped.filter((t) => {
          const matchesUser = Number(t.assigned_user_id) === resolvedUserId;
          if (t._occ_reassigned) return matchesUser;
          const matchesOrder =
            t.order_id && userOrderIds.map(Number).includes(Number(t.order_id));
          return matchesUser || matchesOrder;
        });
      }

      return mapped;
    }
  } catch (occErr) {
    console.warn("mis_task_occurrences fallback:", occErr?.message);
  }

  return fetchMISTasks({
    userId,
    username,
    userRole,
    selectedAssignedUserId,
    orderId,
    skipSync,
  });
};

export const createMISTasksBatch = async ({
  order_id = null,
  tasks,
  created_by = null,
  assigned_user_id = null,
}) => {
  if (!tasks || !tasks.length) return [];

  const validTasks = tasks.filter((t) => t.task_name && t.task_name.trim());
  if (!validTasks.length) return [];

  // If a specific order is selected, assign to that order's company Account Manager (or explicit assigned_user_id)
  if (order_id) {
    let assignedUser = assigned_user_id ? Number(assigned_user_id) : null;
    if (!assignedUser) {
      const [{ data: ord }, { companyByParty }] = await Promise.all([
        supabase.from("orders").select("*").eq("id", Number(order_id)).maybeSingle(),
        fetchCompanyManagerLookup(),
      ]);
      if (ord) {
        const key = String(ord.party_name || "").trim().toLowerCase();
        const comp = companyByParty.get(key);
        const mgrId = comp?.account_manager_id || ord.mis_id || ord.staff_id || null;
        if (mgrId) assignedUser = Number(mgrId);
      }
    }

    const rows = [];
    for (const t of validTasks) {
      const days = Array.isArray(t.days) && t.days.length > 0 ? t.days : [t.day_name || "Monday"];
      for (const day of days) {
        rows.push({
          order_id: Number(order_id),
          assigned_user_id: assignedUser || null,
          task_name: t.task_name.trim(),
          description: t.description?.trim() || null,
          day_name: day,
          start_date: toDateStr(firstOccurrenceOnOrAfter(new Date(), day)),
          status: "Pending",
          created_by: created_by ? Number(created_by) : null,
        });
      }
    }

    const { data, error } = await supabase.from("mis_tasks").insert(rows).select();
    if (error) throw error;
    await syncTaskOccurrences(true);
    return data || [];
  }

  // Automatic fan-out: When creating MIS tasks in general, distribute to ALL orders whose company has an assigned Account Manager!
  const [{ data: allOrders }, { companyByParty }] = await Promise.all([
    pageAllRows(() => supabase.from("orders").select("*").order("id", { ascending: true })),
    fetchCompanyManagerLookup(),
  ]);

  const activeOrders = (allOrders || [])
    .map((o) => {
      const key = String(o.party_name || "").trim().toLowerCase();
      const comp = companyByParty.get(key);
      const mgrId = comp?.account_manager_id || o.mis_id || o.staff_id || null;
      return mgrId ? { ...o, _mgrId: Number(mgrId) } : null;
    })
    .filter(Boolean);

  let rowsToInsert = [];
  if (activeOrders.length > 0) {
    for (const t of validTasks) {
      const days = Array.isArray(t.days) && t.days.length > 0 ? t.days : [t.day_name || "Monday"];
      for (const day of days) {
        const startDateStr = toDateStr(firstOccurrenceOnOrAfter(new Date(), day));
        for (const ord of activeOrders) {
          rowsToInsert.push({
            order_id: ord.id,
            assigned_user_id: ord._mgrId,
            task_name: t.task_name.trim(),
            description: t.description?.trim() || null,
            day_name: day,
            start_date: startDateStr,
            status: "Pending",
            created_by: created_by ? Number(created_by) : null,
          });
        }
      }
    }
  } else {
    // If no orders have MIS yet, create template tasks
    for (const t of validTasks) {
      const days = Array.isArray(t.days) && t.days.length > 0 ? t.days : [t.day_name || "Monday"];
      for (const day of days) {
        rowsToInsert.push({
          order_id: null,
          assigned_user_id: assigned_user_id ? Number(assigned_user_id) : null,
          task_name: t.task_name.trim(),
          description: t.description?.trim() || null,
          day_name: day,
          start_date: toDateStr(firstOccurrenceOnOrAfter(new Date(), day)),
          status: "Pending",
          created_by: created_by ? Number(created_by) : null,
        });
      }
    }
  }

  const { data, error } = await supabase.from("mis_tasks").insert(rowsToInsert).select();
  if (error) throw error;
  await syncTaskOccurrences(true);
  return data || [];
};

export const updateMISTaskStatus = async (
  taskId,
  status,
  remarks = null,
  scheduledDateStr = null,
  completedBy = null
) => {
  const nowIso = new Date().toISOString();
  const isDone = String(status || "").toLowerCase() === "completed";

  // Primary path: update occurrence row in mis_task_occurrences
  const occPatch = {
    status,
    updated_at: nowIso,
    completed_at: isDone ? nowIso : null,
    ...(remarks !== null ? { remarks: remarks ? String(remarks).trim() : null } : {}),
    ...(isDone && completedBy ? { completed_by: Number(completedBy) } : {}),
  };

  const { data: occData, error: occErr } = await supabase
    .from("mis_task_occurrences")
    .update(occPatch)
    .eq("id", taskId)
    .select()
    .maybeSingle();

  if (!occErr && occData) {
    return occData;
  }
  // The id is an occurrence id. Only when the occurrences table itself is missing
  // (legacy/local mode) is it a mis_tasks id; otherwise updating mis_tasks with it
  // would change an unrelated template.
  const occMsg = occErr?.message || "";
  const occTableMissing =
    !!occErr &&
    (occErr.code === "42P01" ||
      occErr.code === "PGRST205" ||
      (/mis_task_occurrences/i.test(occMsg) && /does not exist|schema cache/i.test(occMsg)));
  if (occErr && !occTableMissing) throw occErr;
  if (!occErr && !occData) {
    throw new Error("This MIS task could not be found. Refresh and try again.");
  }

  // Fallback for legacy/local mode
  const patch = {
    status,
    updated_at: nowIso,
  };
  if (remarks !== null) patch.remarks = remarks ? String(remarks).trim() : null;
  if (isDone) {
    patch.last_completed_at = nowIso;
    if (scheduledDateStr) patch.start_date = scheduledDateStr;
  }

  const { data, error } = await supabase
    .from("mis_tasks")
    .update(patch)
    .eq("id", taskId)
    .select()
    .single();

  if (error) throw error;
  return data;
};

export const updateMISTask = async (taskId, updates = {}) => {
  const patch = {
    ...updates,
    updated_at: new Date().toISOString(),
  };
  if (patch.assigned_user_id !== undefined) {
    patch.assigned_user_id = patch.assigned_user_id ? Number(patch.assigned_user_id) : null;
  }
  if (patch.order_id !== undefined) {
    patch.order_id = patch.order_id ? Number(patch.order_id) : null;
  }
  if (patch.status === "Completed" && !patch.last_completed_at) {
    patch.last_completed_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from("mis_tasks")
    .update(patch)
    .eq("id", taskId)
    .select(`
      *,
      order:orders!order_id(id, serial_number, party_name),
      assigned_user:users!assigned_user_id(id, name, username)
    `)
    .single();

  if (error) {
    const res = await supabase.from("mis_tasks").update(patch).eq("id", taskId).select().single();
    if (res.error) throw res.error;
    return res.data;
  }

  if (patch.assigned_user_id !== undefined) {
    try {
      await supabase
        .from("mis_task_occurrences")
        .update({ assigned_user_id: patch.assigned_user_id })
        .eq("mis_task_id", taskId)
        .is("owner_user_id", null) // per-person rows of a general task keep their own assignee
        .neq("status", "Completed");
    } catch {
      /* ignore if table not present */
    }
  }
  return data;
};

export const deleteMISTask = async (taskId) => {
  const { error } = await supabase.from("mis_tasks").delete().eq("id", taskId);
  if (error) throw error;
  return true;
};

/** Company List: systems joined with company user credentials fallback */
export const fetchCompanyList = async () => {
  try {
    const { data, error } = await supabase
      .from("systems")
      .select(
        `
        id,
        company_id,
        name,
        description,
        department_name,
        company_username,
        company_password,
        type_of_system,
        status_of_system,
        website_link,
        company:users!systems_company_id_fkey ( id, username, password, company_name, name )
      `
      )
      .order("id", { ascending: true });
    if (!error && data) {
      return data.map((s, i) => ({
        serial_no: i + 1,
        company_id: s.company_id,
        department: s.department_name || "—",
        system_name: s.name,
        description_of_system: s.description || "—",
        company_username:
          s.company_username || s.company?.username || "—",
        company_password:
          s.company_password || s.company?.password || "—",
        company_name: s.company?.company_name || s.company?.name || "—",
        status_of_system: s.status_of_system,
        type_of_system: s.type_of_system,
      }));
    }
  } catch {
    /* fall through */
  }

  // Local fallback from seed-shaped localStorage if any
  try {
    const raw = localStorage.getItem("botivate_company_list_v1");
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return [];
};

// ─── Testing workflow & Task Delivery (persisted in Supabase) ────────────────

const TASK_TESTING_SELECT = `
  *,
  task:user_tasks!task_testing_task_id_fkey ( id, task_no, status, time_required ),
  subtask:task_subtasks!task_testing_subtask_id_fkey (
    id, task_no, status, relation_type, issue_remarks,
    source_testing:task_testing!task_subtasks_source_testing_id_fkey (
      id, tester_type, tester_id, delivery_group,
      tester:users!task_testing_tester_id_fkey ( id, name )
    )
  ),
  made_by_user:users!task_testing_made_by_fkey ( id, name, username ),
  tester:users!task_testing_tester_id_fkey ( id, name, username ),
  assigned_by_user:users!task_testing_assigned_by_fkey ( id, name ),
  company:users!task_testing_company_id_fkey ( id, name, company_name ),
  system:systems!task_testing_system_id_fkey ( id, name ),
  reworks:task_subtasks!task_subtasks_source_testing_id_fkey ( id, relation_type, task_no, status )
`;

// Compatibility helpers: no longer using localStorage overrides
export const getTaskOverrides = () => ({});
export const getLocalTasks = () => [];

export const TESTER_TYPES = ["Frontend", "Backend"];

/** A delivery is split into one Frontend + one Backend testing row; both share delivery_group (= first row's id). */
const groupOf = (r) => {
  const src = r.subtask?.source_testing;
  return src?.delivery_group || src?.id || r.delivery_group || r.id;
};

export const dispatchNo = (row) => `DSP-${String(groupOf(row || {}) || "").padStart(4, "0")}`;

/** For a delivery row with multiple parts (historical re-tests), returns only the latest active part per test type. */
export const activePartsOf = (parts = []) => {
  if (!parts.length) return [];
  const byType = new Map();
  const sorted = [...parts].sort((a, b) => b.id - a.id);
  const untyped = [];
  for (const p of sorted) {
    const t = p.tester_type || p.parent_issue?.source_tester_type;
    if (t) {
      if (!byType.has(t)) byType.set(t, p);
    } else {
      untyped.push(p);
    }
  }
  if (byType.size > 0) {
    const order = ["Frontend", "Backend"];
    const res = [];
    for (const t of order) {
      if (byType.has(t)) res.push(byType.get(t));
    }
    for (const [t, p] of byType.entries()) {
      if (!order.includes(t)) res.push(p);
    }
    return res;
  }
  return untyped.slice(0, 1);
};

/**
 * Testing id per row: task no + F (Frontend) / B (Backend), e.g. TASK-00037-F / TASK-00037-B.
 * A sub-task's delivery shows the sub-task (TASK-00037-1-F); the main task stays on `root_task`.
 */
const annotateTestingNos = (rows) => {
  for (const r of rows) {
    const sub = r.subtask;
    const sourceTesting = sub?.source_testing;
    if (sub) {
      r.root_task = r.task;
      r.task = { id: sub.id, task_no: sub.task_no, status: sub.status };
    }
    if (!r.tester_type && sourceTesting?.tester_type) {
      r.tester_type = sourceTesting.tester_type;
    }
    if (sub) {
      r.parent_issue = {
        relation_type: sub.relation_type,
        remarks: sub.issue_remarks,
        source_tester_type: sourceTesting?.tester_type,
        previous_tester: sourceTesting?.tester,
        previous_tester_id: sourceTesting?.tester_id,
      };
    }
    if (!r.tester_type) continue;
    const taskNo = r.task?.task_no || `TASK-${String(r.task_id || "").padStart(5, "0")}`;
    r.testing_no = `${taskNo}-${r.tester_type === "Backend" ? "B" : "F"}`;
  }
  return rows;
};

/** Types of work that enter the Order System pipeline (Assign Tester → Approval → Inform). */
export const ORDER_SYSTEM_WORK_TYPES = ["System Actual", "System Dummy", "New System"];

/** Canonicalize a system work type string to its matching ORDER_SYSTEM_WORK_TYPES label if possible. */
export const normalizeSystemWorkType = (typeOfWork) => {
  const raw = (typeOfWork || "").toString().trim();
  if (!raw) return "";
  const normalized = raw.replace(/\s+/g, " ").toLowerCase();
  const exact = ORDER_SYSTEM_WORK_TYPES.find((w) => w.toLowerCase() === normalized);
  if (exact) return exact;
  if (/system\s*actual/i.test(raw)) return "System Actual";
  if (/system\s*dummy/i.test(raw)) return "System Dummy";
  if (/new\s*system/i.test(raw)) return "New System";
  return raw;
};

/** Whether a work type belongs to the testing/delivery pipeline (System Actual / System Dummy / New System). */
export const isSystemWorkType = (typeOfWork) =>
  ORDER_SYSTEM_WORK_TYPES.includes(normalizeSystemWorkType(typeOfWork));

/**
 * Whether a task's work type can be bulk-completed straight to "Complete" without the
 * delivery form. System Actual / System Dummy / New System require manual inputs
 * (system link / id / pass), so they are excluded. Everything else — Existing System
 * Edit & Update, (Complaint Report) Error Received, Meeting — carries its details
 * forward silently and can be completed in bulk.
 */
export const isBulkCompletableType = (typeOfWork) => {
  const t = (typeOfWork || "").toString().trim();
  if (!t) return false;
  return !isSystemWorkType(t);
};

export const fetchTaskTesting = async () => {
  const { data, error } = await supabase
    .from("task_testing")
    .select(TASK_TESTING_SELECT)
    .in("type_of_product", ORDER_SYSTEM_WORK_TYPES)
    .order("id", { ascending: false });
  if (error) {
    console.error("fetchTaskTesting error:", error);
    throw error;
  }
  return annotateTestingNos(data || []);
};

/** One entry per delivery (its first row) with all its testing rows attached as `parts`. */
const groupDeliveries = (rows) => {
  const groups = new Map();
  for (const r of rows) {
    const k = groupOf(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const k = groupOf(r);
    if (seen.has(k)) continue;
    seen.add(k);
    const parts = groups.get(k);
    const primary = parts.find((p) => p.id === k) || parts[0];
    out.push({ ...primary, parts });
  }
  return out;
};

/**
 * A delivery's current round: its latest part per tester type. A sub-task's re-delivery joins the
 * delivery it was raised on, so after Approval / Inform "Not Done" the old parts keep their result
 * while the re-delivery starts fresh. The stage is Pending while any latest part is still Pending,
 * otherwise it is the newest part's result. The entry is the newest latest part (its id is the one
 * the stage result is saved on) with all parts attached.
 */
const currentRound = (d) => {
  const active = activePartsOf(d.parts);
  const newest = [...active].sort((a, b) => b.id - a.id)[0] || d;
  const stageStatus = (field) =>
    active.some((p) => (p[field] || "Pending") === "Pending") ? "Pending" : newest[field];
  return {
    ...newest,
    parts: d.parts,
    roundParts: active,
    approval_status: stageStatus("approval_status"),
    inform_status: stageStatus("inform_status"),
  };
};

/**
 * Delivery testing is Done ONLY when ALL assigned test types (Frontend, Backend, or both)
 * have completed and their latest test result is "Done".
 * If any test has an Issue or is Pending, testingDone is FALSE.
 */
const testingDone = (d) => {
  if (!d.parts || d.parts.length === 0) return false;

  const types = [
    ...new Set(
      d.parts
        .map((p) => p.tester_type || p.parent_issue?.source_tester_type)
        .filter(Boolean)
    ),
  ];

  // Legacy single-test rows without tester_type
  if (types.length === 0) {
    return d.parts.every((p) => p.tester_id && p.test_status === "Done");
  }

  // Every assigned testing type must have its latest test completed as "Done"
  for (const t of types) {
    const partsOfT = d.parts
      .filter((p) => (p.tester_type || p.parent_issue?.source_tester_type) === t)
      .sort((a, b) => b.id - a.id);
    const latest = partsOfT[0];
    if (!latest || !latest.tester_id || latest.test_status !== "Done") {
      return false;
    }
  }

  return true;
};

/** Calls a Postgres function; each one runs as a single transaction (see migration_task_subtasks.sql). */
const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    console.error(`${fn} error:`, error);
    throw error;
  }
  return data;
};

/** Task Update -> Complete: close the task in user_tasks + queue it in task_testing (one transaction). */
export const completeTaskWithDelivery = async ({
  task,
  systemLink,
  githubLink,
  loginId,
  password,
  remarks,
  madeByUserId,
  madeByName,
}) => {
  const madeBy = madeByUserId || task.assignedMember1Id || task.assigned_member_1 || null;
  const companyId = task.companyId || task.company_id || null;
  const systemId = task.systemId || task.system_id || null;
  const typeOfProduct = normalizeSystemWorkType(task.typeOfWork || task.type_of_work) || null;

  return rpc("complete_task_with_delivery", {
    p_task_id: Number(task.id),
    p_system_link: systemLink || null,
    p_github_link: githubLink || null,
    p_login_id: loginId || null,
    p_password: password || null,
    p_remarks: remarks || null,
    p_made_by: madeBy ? Number(madeBy) : null,
    p_company_id: companyId ? Number(companyId) : null,
    p_system_id: systemId ? Number(systemId) : null,
    p_type_of_product: typeOfProduct,
  });
};

/**
 * Task Update -> Complete (non-system types only): marks the task Completed directly,
 * WITHOUT inserting into task_testing / Order System pipeline.
 */
export const completeTaskSimple = async ({ taskId, remarks, madeByUserId }) => {
  const now = new Date().toISOString();
  const table = await taskTableOf(taskId);
  const patch = {
    status: "Completed",
    completed_at: now,
    updated_at: now,
  };
  if (remarks) patch.remarks = remarks;
  const { error } = await supabase.from(table).update(patch).eq("id", taskId);
  if (error) throw error;
};

/**
 * Complete a single pending task to "Complete" WITHOUT the delivery form — the bulk-complete
 * path. Only valid for types where {@link isBulkCompletableType} is true (never the system
 * types). None of these enter the testing pipeline, so they are marked "Completed" directly
 * and never move through "In Testing".
 */
export const bulkCompleteTask = async ({ task, remarks = "", madeByUserId }) => {
  const typeOfWork = task.typeOfWork || task.type_of_work || "";
  if (!isBulkCompletableType(typeOfWork)) {
    throw new Error(
      `"${typeOfWork || "This"}" requires delivery details and cannot be completed in bulk.`
    );
  }

  // None of the bulk-completable types (Existing System Edit & Update, (Complaint Report)
  // Error Received, Meeting, …) enter the testing pipeline: complete them directly to
  // "Completed" without moving through "In Testing".
  await completeTaskSimple({ taskId: task.id, remarks, madeByUserId });
  return { delivery: false };
};

/** Task Update -> Pending: new expected delivery date + remark, task stays pending in DB. */
export const postponeTask = async ({ taskId, expectedDate, remarks }) => {
  const now = new Date().toISOString();
  const patch = {
    expected_date_to_close: safeToISO(expectedDate, now),
    updated_at: now,
  };
  if (remarks) patch.remarks = remarks;

  const { error } = await supabase
    .from(await taskTableOf(taskId))
    .update(patch)
    .eq("id", taskId);
  if (error) {
    console.error("postponeTask error:", error);
    throw error;
  }
};

/**
 * Assign Frontend and/or Backend testers to a delivery row. `testers` = { Frontend: userId, Backend: userId }
 * (either or both may be selected).
 */
export const assignTester = async (row, { testers, expectedDate, remarks, assignedBy }) => {
  const res = await rpc("assign_testers", {
    p_testing_id: row.id,
    p_frontend_tester_id: testers.Frontend ? Number(testers.Frontend) : null,
    p_backend_tester_id: testers.Backend ? Number(testers.Backend) : null,
    p_expected_date: expectedDate ? safeToISO(expectedDate) : null,
    p_remarks: remarks || null,
    p_assigned_by: assignedBy ? Number(assignedBy) : null,
  });

  // Cleanup guard: if only one tester was assigned, remove any phantom unassigned row
  // created by older versions of the SQL function.
  const dGroup = row.delivery_group || row.id;
  const unselectedTypes = TESTER_TYPES.filter((t) => !testers[t]);
  if (unselectedTypes.length > 0) {
    try {
      await supabase
        .from("task_testing")
        .delete()
        .eq("delivery_group", dGroup)
        .is("tester_id", null)
        .in("tester_type", unselectedTypes);
    } catch {
      /* ignore */
    }
  }

  return res;
};

/**
 * Saves a Tester / Approval / Inform result. A failing result (Issue / Not Done) also creates the
 * sub-task in task_subtasks (TASK-00047 -> TASK-00047-1, ...) — all in one transaction.
 * A test Done that finishes the delivery's testing marks the main task Completed.
 * Returns the new rework task id, if any.
 */
const STAGE_BADGE = { test: "tester", approval: "approval-delivery", inform: "inform-customer" };

const submitStageResult = async (stage, row, { status, remarks, byUserId, byName }) => {
  const childId = await rpc("submit_stage_result", {
    p_testing_id: row.id,
    p_stage: stage,
    p_status: status,
    p_remarks: remarks || null,
    p_by_user_id: byUserId ? Number(byUserId) : null,
    p_by_name: byName || null,
  });
  // sidebar badges now, not on its next poll: the row leaves this stage's pending list, and an
  // Issue / Not Done adds a sub-task to Pending Tasks for the person who made it
  const delta = status === "Pending" ? {} : { [STAGE_BADGE[stage]]: -1 };
  if (childId) delta["pending-tasks"] = 1;
  requestCountsRefresh(delta, { pendingTaskOwner: row.made_by });
  return childId;
};

const STAGE_FIELDS = {
  approval: ["approval_status", "approval_remarks", "approval_checked_at", "approval_checked_by"],
  inform: ["inform_status", "inform_remarks", "inform_checked_at", "inform_checked_by"],
};

/**
 * submit_stage_result saves the result on `row`'s delivery_group only, but a sub-task's
 * re-delivery has its own group — copy the result onto the delivery's other parts still Pending.
 */
const copyStageResult = async (stage, row, parts = [], { status, remarks, byName }) => {
  const [statusCol, remarksCol, atCol, byCol] = STAGE_FIELDS[stage];
  const rest = parts
    .filter(
      (p) =>
        p.id !== row.id &&
        (p[statusCol] || "Pending") === "Pending" &&
        !(row.delivery_group && p.delivery_group === row.delivery_group)
    )
    .map((p) => p.id);
  if (!rest.length) return;
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("task_testing")
    .update({
      [statusCol]: status,
      [remarksCol]: remarks || null,
      [atCol]: status === "Pending" ? null : now,
      [byCol]: byName || null,
      updated_at: now,
    })
    .in("id", rest);
  if (error) throw error;
};

/**
 * Tester result. Done -> history (the delivery moves to Approval For Delivery once both
 * Frontend and Backend are Done). Pending -> stays in the tester pending list.
 * Issue -> history + new task for the maker.
 */
export const submitTesterResult = (row, opts) => submitStageResult("test", row, opts);

/** Deliveries whose Frontend and Backend tests are both Done; each has its testing rows in `parts`. */
export const fetchApprovalRows = async () =>
  groupDeliveries(await fetchTaskTesting()).filter(testingDone).map(currentRound);

/**
 * Approval For Delivery. Done -> history. Pending -> stays pending.
 * Not Done -> history + new pending task for the maker (Pending Tasks and Tasks Table).
 */
export const submitApprovalResult = async (row, opts) => {
  const childId = await submitStageResult("approval", row, opts);
  await copyStageResult("approval", row, row.roundParts, opts);
  return childId;
};

/**
 * Order Form: registers a new party as a company account (with login + details + account_manager_id),
 * updates an existing company's account_manager_id if provided, and saves any quotation systems under it.
 * Returns { saved, skipped, created, existed, companyId, accountManagerUpdated }.
 */
export const createSystemsForParty = async (partyName, systems = [], login = null, accountManagerId = null) => {
  const companies = await fetchCompanies();
  const key = (partyName || "").trim().toLowerCase();
  let company = companies.find(
    (c) => (c.name || "").toLowerCase() === key || (c.company_name || "").toLowerCase() === key
  );
  let created = null;
  let accountManagerUpdated = false;
  const resolvedMgrId = accountManagerId ? Number(accountManagerId) : null;

  if (!company) {
    // New party: register it as a company account in users (role = 'company')
    const all = await fetchAllUsersForAdmin();
    const taken = new Set(all.map((u) => String(u.username).toLowerCase()));
    const base = key.replace(/[^a-z0-9]+/g, "").slice(0, 14) || "company";
    let username = (login?.username || "").trim() || base;
    if (!login?.username) for (let i = 2; taken.has(username.toLowerCase()); i++) username = `${base}${i}`;
    const password = (login?.password || "").trim() || `${base.slice(0, 8)}@123`;
    company = await createAccount({
      username,
      password,
      name: partyName.trim(),
      company_name: partyName.trim(),
      role: "company",
      phone: (login?.phone || "").trim() || null,
      contact_person: (login?.contact_person || "").trim() || null,
      ...(resolvedMgrId ? { account_manager_id: resolvedMgrId } : {}),
      permission: { dashboard: true, "assign-task": true, "pending-tasks": true },
    });
    created = { username, password };
  } else if (resolvedMgrId && Number(company.account_manager_id || 0) !== resolvedMgrId) {
    await updateAccount(company.id, { account_manager_id: resolvedMgrId });
    accountManagerUpdated = true;
  }

  const systemList = Array.isArray(systems) ? systems : [];
  let saved = 0;
  let skipped = 0;
  if (systemList.length > 0) {
    const existing = await fetchSystems(company.id);
    const taken = new Set(existing.map((s) => (s.name || "").toLowerCase()));
    for (const s of systemList) {
      const name = (s.name || "").trim();
      if (!name || taken.has(name.toLowerCase())) {
        skipped += 1;
        continue;
      }
      const { error } = await supabase.from("systems").insert([
        {
          company_id: company.id,
          name,
          department_name: (s.department || "").trim() || null,
          description: (s.description || "").trim() || null,
          type_of_system: "New System",
          status_of_system: "Development",
        },
      ]);
      if (error) throw error;
      taken.add(name.toLowerCase());
      saved += 1;
    }
  }
  return { saved, skipped, created, existed: !created, companyId: company.id, accountManagerUpdated };
};

/**
 * Systems whose delivery was approved AND the customer has been informed (Inform to Customer = Done).
 * Returns { [systemId]: { dummy?: {link, id, pass}, actual?: {link, id, pass} } } using the latest
 * informed delivery of each kind, so the company's system list can show the logins.
 */
export const fetchDeliveredCredentials = async (companyId) => {
  const rows = (await fetchTaskTesting()).filter(
    (r) =>
      r.approval_status === "Done" &&
      r.inform_status === "Done" &&
      r.system_id != null &&
      (companyId == null || String(r.company_id) === String(companyId))
  );
  const pick = (r) => ({ link: r.system_link || "", id: r.system_login_id || "", pass: r.system_password || "" });
  const out = {};
  // fetchTaskTesting is newest-first, so the first match per kind is the latest
  for (const r of rows) {
    const kind = /dummy/i.test(r.type_of_product || "") ? "dummy" : "actual";
    const k = String(r.system_id);
    out[k] ||= {};
    out[k][kind] ||= pick(r);
  }
  return out;
};

/**
 * Latest link / id / pass entered in Task Update for each system, whatever stage it is in.
 * Returns { [systemId]: { dummy?: {...}, actual?: {...} } } — "dummy" from System Dummy
 * deliveries, "actual" from every other delivery (newest wins). Used for the staff view.
 */
export const fetchLatestCredentials = async (companyId) => {
  const rows = (await fetchTaskTesting()).filter(
    (r) => r.system_id != null && (companyId == null || String(r.company_id) === String(companyId))
  );
  const out = {};
  for (const r of rows) {
    const kind = /dummy/i.test(r.type_of_product || "") ? "dummy" : "actual";
    const k = String(r.system_id);
    out[k] ||= {};
    out[k][kind] ||= { link: r.system_link || "", id: r.system_login_id || "", pass: r.system_password || "" };
  }
  return out;
};

/** Pipeline stage of one delivery (from groupDeliveries): Assign Tester -> Testing -> Approval For Delivery -> Inform to Customer -> Delivered. */
const stageOfDelivery = (d) => {
  const back = (v) => (v === "Issue" || v === "Not Done" ? " (sent back)" : "");
  const { approval_status, inform_status } = currentRound(d);
  if (inform_status === "Done") return "Delivered";
  if (approval_status === "Done") return "Inform to Customer" + back(inform_status);
  if (testingDone(d)) return "Approval For Delivery" + back(approval_status);
  if (d.parts.some((p) => p.tester_id))
    return "Testing" + back(d.parts.some((p) => p.test_status === "Issue") ? "Issue" : "");
  return "Assign Tester";
};

/** Pipeline stage per task: { [taskId]: stage label } for tasks that were delivered (completed). */
export const fetchStageByTask = async (systemId) => {
  const rows = groupDeliveries(await fetchTaskTesting()).filter(
    (r) => r.task_id != null && (systemId == null || String(r.system_id) === String(systemId))
  );
  const out = {};
  for (const r of rows) out[String(r.task_id)] ||= stageOfDelivery(r);
  return out;
};

/** Current pipeline stage per system (latest delivery wins): { [systemId]: stage label }. */
export const fetchStageBySystem = async (companyId) => {
  const rows = groupDeliveries(await fetchTaskTesting()).filter(
    (r) => r.system_id != null && (companyId == null || String(r.company_id) === String(companyId))
  );
  const out = {};
  // newest-first, so the first row per system is the latest delivery
  for (const r of rows) out[String(r.system_id)] ||= stageOfDelivery(r);
  return out;
};

/** Pending item counts per pipeline stage for the sidebar badges (same rules as each stage's Pending tab). */
export const fetchPendingCounts = async ({ userId = null, seesAll = false, withRequests = false, companyId = null, userNames = [] } = {}) => {
  const counts = {};
  const myNames = (Array.isArray(userNames) ? userNames : [userNames])
    .filter(Boolean)
    .map((n) => String(n).trim().toLowerCase());

  // Delegated tasks feed the Delegation Tasks badge.
  const delegatedTasksP = fetchDelegatedTasks().catch(() => []);
  // Pending delegated tasks scoped to the logged-in member (admins see all).
  const scopedPendingDelegated = async () => {
    const dt = (await delegatedTasksP).filter(
      (t) => String(t.status || "").toLowerCase() !== "completed"
    );
    if (seesAll || !userId) return dt;
    return dt.filter(
      (t) =>
        String(t.assigned_to) === String(userId) ||
        String(t.assigned_by) === String(userId)
    );
  };

  // every badge is fetched at the same time, so the slowest query (not the sum of all) sets the delay
  const stageCounts = async () => {
    const rows = await fetchTaskTesting();
    counts["assign-tester"] = rows.filter((r) => !r.tester_id).length;
    counts.tester = rows.filter(
      (r) => r.tester_id && r.test_status === "Pending" && (seesAll || String(r.tester_id) === String(userId))
    ).length;
    counts["approval-delivery"] = groupDeliveries(rows).filter(
      (d) => testingDone(d) && currentRound(d).approval_status === "Pending"
    ).length;
    counts["inform-customer"] = informDeliveries(rows).filter((d) => d.inform_status === "Pending").length;
  };

  const requestCounts = async () => {
    if (!withRequests) return;
    try {
      counts["system-approvals"] = (await fetchSystemRequests()).filter((r) => r.status === "Pending").length;
    } catch {
      counts["system-approvals"] = 0;
    }
  };

  // global counts for page-level badges
  const pendingTaskCounts = async () => {
    try {
      const pendingQuery = (table) => {
        let q = supabase
          .from(table)
          .select("*", { count: "exact", head: true })
          .in("status", ["Pending", "In Progress"])
          .not("assigned_member_1", "is", null);
        if (!seesAll) {
          if (companyId) q = q.eq("company_id", companyId);
          else if (userId) q = q.eq("assigned_member_1", userId);
        }
        return q;
      };
      const [{ count: mainCount }, { count: subCount }] = await Promise.all([
        pendingQuery("user_tasks"),
        pendingQuery("task_subtasks"),
      ]);
      counts["pending-tasks"] = (mainCount || 0) + (subCount || 0);
    } catch {
      counts["pending-tasks"] = 0;
    }
  };

  const checklistCounts = async () => {
    try {
      const [cl, wk] = await Promise.all([fetchChecklistTasks(), fetchWeeklyCalls()]);
      // Members only see weekly calls assigned to them as the calling person
      // (matched by id when available, else by name) — mirror the page scoping.
      const scopedCalls = seesAll
        ? wk
        : wk.filter((t) => {
            if (userId == null && myNames.length === 0) return true;
            if (
              userId != null &&
              t.calling_person_id != null &&
              String(t.calling_person_id) === String(userId)
            ) {
              return true;
            }
            const callerName = String(t.calling_person_name || "").trim().toLowerCase();
            return callerName !== "" && myNames.includes(callerName);
          });
      const pendingCalls = scopedCalls.filter(
        (t) => String(t.status || "").toLowerCase() !== "completed"
      );
      // Checklist pending scoped to the member (admins see all) — mirror the page.
      const pendingChecklist = cl.filter((t) => {
        if (String(t.status || "").toLowerCase() === "completed") return false;
        if (seesAll || !userId) return true;
        return String(t.assigned_to ?? "") === String(userId);
      });
      // "Pending Task" badge = checklist + weekly calls + MIS tasks (all pending).
      // Delegation has its own page and badge ("delegation-tasks").
      const misRows = await fetchMISOccurrences({
        userId,
        userRole: seesAll ? "admin" : "employee",
        skipSync: true,
      }).catch(() => []);
      const pendingMisCount = (Array.isArray(misRows) ? misRows : []).filter(
        (t) => String(t.status || "").toLowerCase() !== "completed"
      ).length;
      counts["checklist-pending"] =
        pendingChecklist.length +
        pendingCalls.length +
        pendingMisCount;
    } catch {
      counts["checklist-pending"] = 0;
    }
  };

  const delegationCounts = async () => {
    try {
      const dt = await scopedPendingDelegated();
      counts["delegation-tasks"] = dt.length;
    } catch {
      counts["delegation-tasks"] = 0;
    }
  };

  const orderCounts = async () => {
    try {
      const ord = await fetchOrders();
      counts["order-list"] = ord.filter(t => {
        const s = String(t.status || "").toLowerCase();
        return s !== "completed" && s !== "cancelled";
      }).length;
    } catch {
      counts["order-list"] = 0;
    }
  };

  // a failing testing fetch still rejects (the sidebar keeps its last counts), as before
  await Promise.all([
    stageCounts(),
    requestCounts(),
    pendingTaskCounts(),
    checklistCounts(),
    delegationCounts(),
    orderCounts(),
  ]);
  return counts;
};

/**
 * One entry per delivery (dispatch) that has approved parts. A delivery's Frontend / Backend rows
 * and its sub-tasks' re-deliveries all share one dispatch number, so they are shown as one row:
 * the newest approved part (its link / id / pass is what the customer gets), with every approved
 * part in `informParts`. Pending while any approved part has not been informed yet.
 */
const informDeliveries = (rows) =>
  groupDeliveries(rows)
    .map((d) => {
      // parts are newest-first (fetchTaskTesting order)
      const approved = d.parts.filter((p) => p.approval_status === "Done");
      if (!approved.length) return null;
      const latest = approved[0];
      const pending = approved.some((p) => (p.inform_status || "Pending") === "Pending");
      return {
        ...latest,
        parts: d.parts,
        informParts: approved,
        inform_status: pending ? "Pending" : latest.inform_status,
      };
    })
    .filter(Boolean);

/**
 * Per-page KPI counts for the order pipeline pages (Profile Page module sections).
 * Each entry: { total, done, pending, extra? }. A page whose query fails is left out.
 * `seesAll` (admins) counts every tester's rows on the Tester page; members only their own.
 */
export const fetchPipelineStats = async ({ userId = null, seesAll = false, pages = null } = {}) => {
  const out = {};
  const want = (k) => !pages || pages.includes(k);
  const lc = (v) => String(v || "").toLowerCase();

  const needTesting = ["assign-tester", "tester", "approval-delivery", "inform-customer"].some(want);
  let rows = [];
  if (needTesting) {
    try {
      rows = await fetchTaskTesting();
    } catch {
      rows = null;
    }
  }

  if (rows) {
    if (want("assign-tester")) {
      const assigned = rows.filter((r) => r.tester_id).length;
      out["assign-tester"] = { total: rows.length, done: assigned, pending: rows.length - assigned };
    }
    if (want("tester")) {
      const mine = rows.filter((r) => r.tester_id && (seesAll || String(r.tester_id) === String(userId)));
      const done = mine.filter((r) => r.test_status === "Done").length;
      const issue = mine.filter((r) => r.test_status === "Issue").length;
      out.tester = {
        total: mine.length,
        done,
        pending: mine.filter((r) => r.test_status === "Pending").length,
        extra: { label: "Issues", value: issue },
      };
    }
    if (want("approval-delivery")) {
      const ready = groupDeliveries(rows).filter(testingDone).map(currentRound);
      const done = ready.filter((d) => d.approval_status === "Done").length;
      const pending = ready.filter((d) => d.approval_status === "Pending").length;
      out["approval-delivery"] = {
        total: ready.length,
        done,
        pending,
        extra: { label: "Not done", value: ready.length - done - pending },
      };
    }
    if (want("inform-customer")) {
      const inf = informDeliveries(rows);
      const done = inf.filter((d) => d.inform_status === "Done").length;
      const pending = inf.filter((d) => d.inform_status === "Pending").length;
      out["inform-customer"] = {
        total: inf.length,
        done,
        pending,
        extra: { label: "Not done", value: inf.length - done - pending },
      };
    }
  }

  if (want("system-approvals")) {
    try {
      const reqs = await fetchSystemRequests();
      out["system-approvals"] = {
        total: reqs.length,
        done: reqs.filter((r) => lc(r.status) === "approved").length,
        pending: reqs.filter((r) => lc(r.status) === "pending").length,
        extra: { label: "Rejected", value: reqs.filter((r) => lc(r.status) === "rejected").length },
      };
    } catch {
      /* skip */
    }
  }

  if (want("order-list")) {
    try {
      const ord = await fetchOrders();
      const done = ord.filter((o) => lc(o.status) === "completed").length;
      const cancelled = ord.filter((o) => lc(o.status) === "cancelled").length;
      out["order-list"] = {
        total: ord.length,
        done,
        pending: ord.length - done - cancelled,
        extra: { label: "Cancelled", value: cancelled },
      };
    } catch {
      /* skip */
    }
  }
  return out;
};

/** Deliveries approved (Approval For Delivery = Done) that await / had informing the customer. */
export const fetchInformRows = async () => informDeliveries(await fetchTaskTesting());

/**
 * Rows of the three order-pipeline stages from ONE testing read (used by the MIS Dashboard):
 * assign = every testing row (tester_id empty = Assign Tester pending), approval = deliveries whose
 * testing is Done, inform = deliveries with an approved part.
 */
export const fetchStageRows = async () => {
  const rows = await fetchTaskTesting();
  return {
    assign: rows,
    approval: groupDeliveries(rows).filter(testingDone).map(currentRound),
    inform: informDeliveries(rows),
  };
};

/**
 * Inform to Customer. Done -> history. Pending -> stays pending.
 * Not Done -> history + new pending task for the maker (Pending Tasks and Tasks Table).
 * Saved on the delivery's newest approved part (one rework at most), then copied onto its
 * other approved parts that were still pending.
 */
export const submitInformResult = async (row, opts) => {
  const childId = await submitStageResult("inform", row, opts);
  await copyStageResult("inform", row, row.informParts, opts);
  return childId;
};

/** Register a typed system under the company (reuses an existing one with the same name). */
export const createSystemForCompany = async ({
  companyId,
  name,
  dummy = false,
  typeOfSystem = "New System",
  statusOfSystem = "Development",
  department = null,
  description = null,
  link = null,
}) => {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("System name is required.");
  if (!companyId) throw new Error("Company is required.");
  const existing = (await fetchSystems(companyId)).find(
    (s) => (s.name || "").toLowerCase() === clean.toLowerCase()
  );
  if (existing) return existing;
  const cleanLink = String(link || "").trim() || null;
  const cleanDesc = String(description || "").trim() || null;
  const cleanDept = String(department || "").trim() || null;
  const { data, error } = await supabase
    .from("systems")
    .insert([
      {
        company_id: Number(companyId),
        name: clean,
        type_of_system: typeOfSystem || "New System",
        status_of_system: statusOfSystem || "Development",
        environment: dummy ? "dummy" : "original",
        department_name: cleanDept,
        description: cleanDesc,
        ...(cleanLink ? (dummy ? { dummy_link: cleanLink } : { website_link: cleanLink }) : {}),
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return data;
};

// ─── New system requests (company asks -> superadmin approves -> system joins the company list) ───

const REQUEST_SELECT = "*, company:users!system_requests_company_id_fkey ( id, name, company_name )";

export const createSystemRequest = async ({ companyId, name, department, description, priority, neededBy, requestedBy, attachmentUrl, attachmentName }) => {
  const { error } = await supabase.from("system_requests").insert([
    {
      company_id: Number(companyId),
      system_name: String(name).trim(),
      department: (department || "").trim() || null,
      description: (description || "").trim(),
      priority: priority || "Medium",
      needed_by: neededBy || null,
      attachment_url: attachmentUrl || null,
      attachment_name: attachmentName || null,
      requested_by: requestedBy ? Number(requestedBy) : null,
      status: "Pending",
    },
  ]);
  if (error) throw error;
};

export const fetchSystemRequests = async () => {
  const { data, error } = await supabase
    .from("system_requests")
    .select(REQUEST_SELECT)
    .order("id", { ascending: false });
  if (error) throw error;
  return data || [];
};

/** Approve: the system is added to the company's systems list and a build task is opened. */
export const approveSystemRequest = async (req, { approverId, remarks }) => {
  const system = await createSystemForCompany({
    companyId: req.company_id,
    name: req.system_name,
    department: req.department,
    description: req.description,
  });
  const team = await fetchAssignableMembers();
  const takenFromMember = team.find((m) => Number(m.id) !== Number(approverId));
  const takenFrom = takenFromMember?.name || takenFromMember?.username || "Admin";
  const approverRow = team.find((m) => Number(m.id) === Number(approverId));
  let approverName = approverRow?.name || approverRow?.username;
  if (!approverName) {
    const { data: ur } = await supabase.from("users").select("name, username").eq("id", Number(approverId)).maybeSingle();
    approverName = ur?.name || ur?.username || "Admin";
  }
  const now = new Date();
  await createEmplTask({
    given_date: now.toISOString(),
    posted_by: approverName,
    taken_from: takenFrom,
    company_id: Number(req.company_id),
    type_of_work: "System Actual",
    expected_date_to_close: new Date(req.needed_by || now.getTime() + 7 * 24 * 3600 * 1000).toISOString(),
    description_of_work: `[Approved new system] ${req.system_name} — ${req.description || ""}`,
    system_id: system.id,
    priority: req.priority || "Medium",
    assigned_member_1: null,
    assigned_member_2: null,
    assigned_by: null,
    assigned_at: null,
    status: "Pending",
  });
  const { error } = await supabase
    .from("system_requests")
    .update({
      status: "Approved",
      system_id: system.id,
      decided_by: Number(approverId),
      decided_at: now.toISOString(),
      decision_remarks: remarks || null,
    })
    .eq("id", req.id);
  if (error) throw error;
};

export const rejectSystemRequest = async (req, { approverId, remarks }) => {
  const { error } = await supabase
    .from("system_requests")
    .update({
      status: "Rejected",
      decided_by: Number(approverId),
      decided_at: new Date().toISOString(),
      decision_remarks: remarks || null,
    })
    .eq("id", req.id);
  if (error) throw error;
};

// ---------------------------------------------------------------------------
// Departments — manage organisational departments
// Table: departments (id, name, is_active, created_at, updated_at)
// ---------------------------------------------------------------------------
export const fetchDepartments = async ({ includeInactive = false } = {}) => {
  let query = supabase
    .from("departments")
    .select("id, name, is_active, created_at, updated_at")
    .order("name", { ascending: true });
  if (!includeInactive) query = query.eq("is_active", true);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
};

export const createDepartment = async ({ name }) => {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("Department name is required.");
  const { data, error } = await supabase
    .from("departments")
    .insert([{ name: trimmed, is_active: true }])
    .select("id, name, is_active, created_at, updated_at")
    .single();
  if (error) throw error;
  return data;
};

export const updateDepartment = async (id, { name, is_active }) => {
  if (!id) throw new Error("Department id is required.");
  const patch = {};
  if (name !== undefined) patch.name = String(name).trim();
  if (is_active !== undefined) patch.is_active = !!is_active;
  const { data, error } = await supabase
    .from("departments")
    .update(patch)
    .eq("id", id)
    .select("id, name, is_active, created_at, updated_at")
    .single();
  if (error) throw error;
  return data;
};

export const deleteDepartment = async (id) => {
  if (!id) throw new Error("Department id is required.");
  const { error } = await supabase.from("departments").delete().eq("id", id);
  if (error) throw error;
  return true;
};
