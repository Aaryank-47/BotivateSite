// Data layer for the PC page: loads every task source (Party, Delegation, Checklist,
// Weekly, MIS) into one row shape, pending and completed, so the Tasks / User-wise /
// System-wise views and the reports all read the same rows.

import supabase from "../../../supabaseClient";
import {
  fetchDelegatedTasks,
  fetchChecklistTasks,
  fetchWeeklyCalls,
  fetchMISOccurrences,
  completeDelegatedTask,
  updateChecklistTask,
  updateWeeklyCall,
  updateMISTaskStatus,
  completeTaskSimple,
  isSystemWorkType,
} from "../../../services/schemaApi";
import { getMisTaskCycleInfo } from "../../../utils/misTaskSchedule";

export const SOURCES = [
  { key: "party", label: "Party" },
  { key: "delegation", label: "Delegation" },
  { key: "checklist", label: "Checklist" },
  { key: "weekly", label: "Weekly" },
  { key: "mis", label: "MIS" },
];

export const SOURCE_LABEL = Object.fromEntries(SOURCES.map((s) => [s.key, s.label]));

// ---------------------------------------------------------------------------
// Session helpers
// ---------------------------------------------------------------------------
function readSession() {
  try {
    const raw = sessionStorage.getItem("userSession") || localStorage.getItem("userData");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function resolveCurrentUserId(user, userFilterData) {
  const fromProps =
    userFilterData?.userId || userFilterData?.id || user?.id || user?.userId || null;
  if (fromProps != null && fromProps !== "") return Number(fromProps);
  const s = readSession();
  const id = s?.filterData?.userId || s?.filterData?.id || s?.userId || s?.id || null;
  return id != null && id !== "" ? Number(id) : null;
}

export function resolveCurrentUsername(user, userFilterData) {
  const fromProps = userFilterData?.username || user?.username || null;
  if (fromProps) return String(fromProps);
  const s = readSession();
  return s?.filterData?.username || s?.username || null;
}

export function resolveCurrentName(user, userFilterData) {
  const s = readSession();
  return (
    userFilterData?.name ||
    user?.name ||
    s?.filterData?.name ||
    s?.name ||
    resolveCurrentUsername(user, userFilterData) ||
    "Unknown"
  );
}

export function resolveRole(userRole, user, userFilterData) {
  return String(userRole || user?.type || user?.role || userFilterData?.role || "").toLowerCase();
}

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");

export function toDay(value) {
  if (!value) return null;
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr() {
  return toDay(new Date());
}

export function daysAgoStr(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toDay(d);
}

export function delayDays(planned) {
  if (!planned) return null;
  const p = new Date(String(planned).slice(0, 10) + "T00:00:00");
  if (Number.isNaN(p.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((today - p) / 86400000);
}

export function formatDate(value) {
  if (!value) return "—";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? value + "T00:00:00" : value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function resolveTime(explicitTime, rawDateVal) {
  if (explicitTime) {
    const t = String(explicitTime).trim();
    if (/^\d{1,2}:\d{2}/.test(t)) return t.slice(0, 5);
  }
  if (!rawDateVal) return "18:00";
  const str = String(rawDateVal);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return "18:00";
  const d = new Date(str);
  if (isNaN(d.getTime())) return "18:00";
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) return "18:00";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function hasNoTime(explicitTime, rawDateVal) {
  if (explicitTime && /^\d{1,2}:\d{2}/.test(String(explicitTime).trim())) return false;
  if (!rawDateVal) return false;
  const str = String(rawDateVal);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return true;
  const d = new Date(str);
  if (isNaN(d.getTime())) return false;
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0;
}

const isCompleted = (status) => String(status || "").toLowerCase() === "completed";

function finishRow(row) {
  const planned = row.planned_date ? String(row.planned_date).slice(0, 10) : null;
  const done = row.done_date ? toDay(row.done_date) : null;
  return {
    ...row,
    task_id: String(row.id),
    planned_date: planned,
    done_date: done,
    delay: row.is_done ? null : delayDays(planned),
    on_time: row.is_done ? (planned && done ? done <= planned : null) : null,
    person_key: row.person_id != null ? `id:${row.person_id}` : `name:${row.person_name || "—"}`,
  };
}

// ---------------------------------------------------------------------------
// Systems lookup (name + party) for Delegation / Checklist rows that carry system_id
// ---------------------------------------------------------------------------
async function fetchSystemsByIds(ids) {
  const unique = [...new Set(ids.filter((x) => x != null).map(Number))];
  if (unique.length === 0) return new Map();
  const map = new Map();
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const { data, error } = await supabase
      .from("systems")
      .select("id, name, company:users!systems_company_id_fkey ( id, name, company_name )")
      .in("id", chunk);
    if (error) {
      console.warn("systems lookup:", error.message);
      continue;
    }
    (data || []).forEach((s) => map.set(Number(s.id), s));
  }
  return map;
}

export async function searchSystems(query, limit = 40) {
  let q = supabase
    .from("systems")
    .select("id, name, company:users!systems_company_id_fkey ( id, name, company_name )")
    .order("name", { ascending: true })
    .limit(limit);
  const text = String(query || "").trim();
  if (text) q = q.ilike("name", `%${text.replace(/[%_,()]/g, " ")}%`);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// ---------------------------------------------------------------------------
// Main loader
// ---------------------------------------------------------------------------
/**
 * @param {object} opts
 * @param {boolean} opts.isRestricted employee view: only own tasks
 * @param {number|null} opts.currentUserId
 * @param {string|null} opts.currentUsername
 * @param {string} opts.role
 * @param {string} opts.completedFrom YYYY-MM-DD: completed tasks done on/after this day
 * @returns {Promise<{pending: object[], completed: object[], warnings: string[]}>}
 */
export async function loadPcData({ isRestricted, currentUserId, currentUsername, role, completedFrom }) {
  const warnings = [];
  const mine = (id) => !isRestricted || !currentUserId || Number(id) === Number(currentUserId);

  // ---- Party (user_tasks): pending + completed in range ----
  const partySelect = `
    *,
    company:users!user_tasks_company_id_fkey ( id, name, company_name ),
    systems ( id, name ),
    assigned_member:users!user_tasks_assigned_member_1_fkey ( id, name, username )
  `;
  let partyPendingQ = supabase
    .from("user_tasks")
    .select(partySelect)
    .in("status", ["Pending", "In Progress"])
    .order("expected_date_to_close", { ascending: true });
  let partyDoneQ = supabase
    .from("user_tasks")
    .select(partySelect)
    .eq("status", "Completed")
    .gte("completed_at", `${completedFrom}T00:00:00`)
    .order("completed_at", { ascending: false })
    .limit(5000);
  if (isRestricted && currentUserId) {
    partyPendingQ = partyPendingQ.eq("assigned_member_1", currentUserId);
    partyDoneQ = partyDoneQ.eq("assigned_member_1", currentUserId);
  }

  const [partyPending, partyDone, delRows, clRows, wkRows, misRows] = await Promise.all([
    partyPendingQ,
    partyDoneQ,
    fetchDelegatedTasks().catch((e) => (warnings.push(`Delegation: ${e?.message}`), [])),
    fetchChecklistTasks({ includeInactiveCompleted: true }).catch(
      (e) => (warnings.push(`Checklist: ${e?.message}`), [])
    ),
    fetchWeeklyCalls().catch((e) => (warnings.push(`Weekly: ${e?.message}`), [])),
    fetchMISOccurrences({
      userId: currentUserId,
      username: currentUsername,
      userRole: role || "admin",
      selectedAssignedUserId: "all",
      skipSync: true,
    }).catch((e) => (warnings.push(`MIS: ${e?.message}`), [])),
  ]);
  if (partyPending.error) throw partyPending.error;
  if (partyDone.error) warnings.push(`Party completed: ${partyDone.error.message}`);

  const mapParty = (t) => {
    const party = t.company?.company_name || t.company?.name || "Unknown party";
    const rawPlanned = t.expected_date_to_close || null;
    const planned = rawPlanned ? String(rawPlanned).slice(0, 10) : null;
    const done = isCompleted(t.status);
    return finishRow({
      id: t.id,
      source: "party",
      system_id: t.systems?.id ?? t.system_id ?? null,
      system_name: t.systems?.name || null,
      party_name: party,
      person_id: t.assigned_member?.id ?? t.assigned_member_1 ?? null,
      person_name: t.assigned_member?.name || t.assigned_member?.username || "—",
      task_name: t.description_of_work || t.task_no || "Untitled",
      planned_date: planned,
      planned_time: resolveTime(null, rawPlanned),
      _needs_time_save: !done && rawPlanned && hasNoTime(null, rawPlanned),
      _time_save_field: "expected_date_to_close",
      _time_save_date: planned,
      remarks: t.remarks || "",
      status: t.status,
      type_of_work: t.type_of_work || null,
      is_done: done,
      done_date: t.completed_at,
      completed_by: t.completed_by ?? null,
      completed_by_name: t.completed_by_name || null,
    });
  };

  const rows = [
    ...(partyPending.data || []).map(mapParty),
    ...(partyDone.data || []).map(mapParty),
  ];

  // ---- Delegation ----
  (delRows || [])
    .filter((t) => mine(t.assigned_to))
    .forEach((t) => {
      const rawPlanned = t.planned_date || t.target_date || null;
      const planned = rawPlanned ? String(rawPlanned).slice(0, 10) : null;
      const explicitTime = t.target_time || null;
      const done = isCompleted(t.status);
      rows.push(
        finishRow({
          id: t.id,
          source: "delegation",
          system_id: t.system_id ?? null,
          system_name: null,
          party_name: null,
          person_id: t.assignee?.id ?? t.assigned_to ?? null,
          person_name: t.assignee?.name || t.assignee?.username || "—",
          task_name: t.task_details || "Untitled",
          planned_date: planned,
          planned_time: resolveTime(explicitTime, rawPlanned),
          _needs_time_save: !done && !explicitTime && rawPlanned && hasNoTime(null, rawPlanned),
          _time_save_field: "target_time",
          _time_save_date: planned,
          remarks: t.remarks || "",
          status: t.status,
          is_done: done,
          done_date: t.actual_date || (done ? t.updated_at : null),
          category: t.category || null,
          serial_number: t.serial_number,
          assigned_by_name: t.assigner?.name || t.assigner?.username || null,
          completed_by: t.completed_by ?? null,
          completed_by_name: t.completed_by_name || null,
        })
      );
    });

  // ---- Checklist (occurrences) ----
  (clRows || [])
    .filter((t) => mine(t.assigned_to))
    .forEach((t) => {
      const explicitTime = t.task_time || null;
      const done = isCompleted(t.status);
      rows.push(
        finishRow({
          id: t.id,
          source: "checklist",
          system_id: t.system_id ?? null,
          system_name: null,
          party_name: null,
          person_id: t.assigned_to ?? null,
          person_name: t.doer_name || t.name || "—",
          task_name: t.task_name || "Untitled",
          planned_date: t.occurrence_date || null,
          planned_time: resolveTime(explicitTime, t.occurrence_date),
          _needs_time_save: !done && !explicitTime && !!t.occurrence_date,
          _time_save_field: "task_time",
          _time_save_date: t.occurrence_date,
          _checklist_task_id: t.checklist_task_id || null,
          remarks: t.remarks || "",
          status: t.status,
          is_done: done,
          done_date: t.completed_at || (done ? t.updated_at : null),
          is_occurrence: !!t.is_occurrence,
          category: t.task_type || null,
          completed_by: t.completed_by ?? null,
          completed_by_name: t.completed_by_name || null,
        })
      );
    });

  // ---- Weekly calls (occurrences) ----
  (wkRows || [])
    .filter((t) => mine(t.calling_person_id ?? t.assigned_to))
    .forEach((t) => {
      const explicitTime = t.calling_time || null;
      const done = isCompleted(t.status);
      rows.push(
        finishRow({
          id: t.id,
          source: "weekly",
          system_id: null,
          system_name: null,
          party_name: t.party_name || null,
          person_id: t.calling_person_id ?? t.assigned_to ?? null,
          person_name: t.calling_person_name || "—",
          task_name: t.task_description || t.party_name || "Untitled",
          planned_date: t.occurrence_date || null,
          planned_time: resolveTime(explicitTime, t.occurrence_date),
          _needs_time_save: !done && !explicitTime && !!t.occurrence_date,
          _time_save_field: "calling_time",
          _time_save_date: t.occurrence_date,
          _weekly_call_id: t.weekly_call_id || null,
          remarks: t.remarks || t.customer_said || "",
          status: t.status,
          is_done: done,
          done_date: t.completed_at || null,
          is_occurrence: !!t.is_occurrence,
          completed_by: t.completed_by ?? null,
          completed_by_name: t.completed_by_name || null,
        })
      );
    });

  // ---- MIS (occurrences) ----
  (misRows || []).forEach((t) => {
    const cycle = t._cycle || getMisTaskCycleInfo(t);
    const done = cycle?.isCompleted ?? isCompleted(t.status);
    const planned = t.due_date || cycle?.scheduledDateStr || null;
    const partyName =
      t.order?.party_name ||
      (Array.isArray(t.managed_companies) && t.managed_companies.length > 0
        ? t.managed_companies.join(", ")
        : null);
    const personName =
      t.assigned_user?.name ||
      t.assigned_user?.username ||
      (Array.isArray(t._associatedManagers) && t._associatedManagers.length > 0
        ? t._associatedManagers.length > 2
          ? `All account managers (${t._associatedManagers.length})`
          : t._associatedManagers.map((m) => m?.name || m?.username).filter(Boolean).join(", ")
        : null) ||
      "—";
    const title = t.task_name || "Untitled";
    rows.push(
      finishRow({
        id: t.id,
        source: "mis",
        system_id: null,
        system_name: null,
        party_name: partyName,
        person_id: t.assigned_user?.id ?? t.assigned_user_id ?? null,
        person_name: personName,
        task_name: t.description ? `${title} — ${t.description}` : title,
        planned_date: planned,
        planned_time: resolveTime(null, planned),
        _needs_time_save: false,
        remarks: t.remarks || "",
        status: t.status,
        is_done: done,
        done_date: t.completed_at || t.last_completed_at || null,
        is_occurrence: !!t.is_occurrence,
        completed_by: t.completed_by ?? null,
        completed_by_name: t.completed_by_name || null,
      })
    );
  });

  // ---- Fill system name + party for Delegation / Checklist rows linked to a system ----
  const needSystem = rows.filter((r) => r.system_id != null && !r.system_name).map((r) => r.system_id);
  if (needSystem.length) {
    const sysMap = await fetchSystemsByIds(needSystem);
    rows.forEach((r) => {
      if (r.system_id == null || r.system_name) return;
      const s = sysMap.get(Number(r.system_id));
      if (!s) return;
      r.system_name = s.name;
      if (!r.party_name) r.party_name = s.company?.company_name || s.company?.name || null;
    });
  }

  // ---- Unique keys (one DB row can expand into several occurrences) ----
  const seen = new Map();
  rows.forEach((r) => {
    const base = `${r.source}-${r.id}-${r.planned_date || "na"}-${r.is_done ? "d" : "p"}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    r._key = n === 1 ? base : `${base}#${n}`;
  });

  const pending = rows.filter((r) => !r.is_done);
  const completed = rows.filter((r) => r.is_done && r.done_date && r.done_date >= completedFrom);
  return { pending, completed, warnings };
}

// ---------------------------------------------------------------------------
// Aggregations used by the views and the PDF/CSV reports
// ---------------------------------------------------------------------------

/**
 * On-time % = tasks completed on/before their planned date
 *             ÷ (completed tasks that have a planned date + pending tasks already overdue).
 * An overdue pending task already missed its date, so it counts as late; pending tasks
 * not yet due are left out (they can still be done on time). null = nothing to judge yet.
 */
export function onTimePercent(onTime, judgedCompleted, overduePending) {
  const total = judgedCompleted + overduePending;
  return total ? Math.round((onTime / total) * 100) : null;
}

function emptyBucket(extra) {
  return {
    pending: 0,
    overdue: 0,
    dueToday: 0,
    delaySum: 0,
    maxDelay: 0,
    completed: 0,
    judged: 0, // completed rows that have a planned date (on_time is true/false)
    onTime: 0,
    bySource: Object.fromEntries(SOURCES.map((s) => [s.key, 0])),
    pendingRows: [],
    completedRows: [],
    ...extra,
  };
}

function addPending(b, r) {
  b.pending += 1;
  b.bySource[r.source] = (b.bySource[r.source] || 0) + 1;
  if (r.delay > 0) {
    b.overdue += 1;
    b.delaySum += r.delay;
    b.maxDelay = Math.max(b.maxDelay, r.delay);
  } else if (r.delay === 0) {
    b.dueToday += 1;
  }
  b.pendingRows.push(r);
}

function addCompleted(b, r) {
  b.completed += 1;
  if (r.on_time != null) b.judged += 1;
  if (r.on_time) b.onTime += 1;
  b.completedRows.push(r);
}

function finishBucket(b) {
  return {
    ...b,
    avgDelay: b.overdue ? Math.round(b.delaySum / b.overdue) : 0,
    onTimePct: onTimePercent(b.onTime, b.judged, b.overdue),
    pendingRows: [...b.pendingRows].sort((x, y) => (y.delay ?? -9999) - (x.delay ?? -9999)),
  };
}

export function groupByUser(pending, completed) {
  const map = new Map();
  const get = (r) => {
    if (!map.has(r.person_key)) {
      map.set(r.person_key, emptyBucket({ key: r.person_key, person_id: r.person_id, name: r.person_name }));
    }
    return map.get(r.person_key);
  };
  pending.forEach((r) => addPending(get(r), r));
  completed.forEach((r) => addCompleted(get(r), r));
  return [...map.values()].map(finishBucket).sort((a, b) => b.overdue - a.overdue || b.pending - a.pending);
}

export const NO_SYSTEM_KEY = "none";

export function groupBySystem(pending, completed) {
  const map = new Map();
  const get = (r) => {
    const key = r.system_id != null ? `sys:${r.system_id}` : NO_SYSTEM_KEY;
    if (!map.has(key)) {
      map.set(
        key,
        emptyBucket({
          key,
          system_id: r.system_id,
          name: r.system_id != null ? r.system_name || `System #${r.system_id}` : "No system linked",
          party: r.system_id != null ? r.party_name || "—" : "—",
          people: new Set(),
        })
      );
    }
    return map.get(key);
  };
  pending.forEach((r) => {
    const b = get(r);
    addPending(b, r);
    if (r.person_name && r.person_name !== "—") b.people.add(r.person_name);
  });
  completed.forEach((r) => addCompleted(get(r), r));
  return [...map.values()]
    .map((b) => ({ ...finishBucket(b), people: [...b.people] }))
    .sort((a, b) => {
      if (a.key === NO_SYSTEM_KEY) return 1;
      if (b.key === NO_SYSTEM_KEY) return -1;
      return b.overdue - a.overdue || b.pending - a.pending;
    });
}

// ---------------------------------------------------------------------------
// Task completion (Admin only)
// ---------------------------------------------------------------------------
/**
 * Whether an Admin may complete this row straight from the PC Page.
 * System Actual / System Dummy / New System party tasks must go through the delivery
 * form + testing pipeline (Task Update), so they are never completable here.
 */
export function canAdminComplete(row) {
  if (!row || row.is_done) return false;
  if (row.source === "party" && row.type_of_work && isSystemWorkType(row.type_of_work)) return false;
  return true;
}

/** Mark a single PC row as Completed in its underlying table. */
export async function completePcTask(row, currentUserId = null, currentUserName = null) {
  if (!row || row.is_done) return;
  if (!canAdminComplete(row)) {
    throw new Error(`"${row.type_of_work}" tasks need the delivery form and cannot be completed here.`);
  }
  const remarks = row.remarks || "";
  switch (row.source) {
    case "delegation":
      return completeDelegatedTask(
        row.id,
        remarks,
        row.planned_date || null,
        currentUserId,
        currentUserName
      );
    case "checklist":
      return updateChecklistTask(row.id, {
        status: "Completed",
        remarks,
        completed_by: currentUserId,
        completed_by_name: currentUserName,
      });
    case "weekly":
      return updateWeeklyCall(row.id, {
        status: "Completed",
        remarks,
        completed_by: currentUserId,
        completed_by_name: currentUserName,
      });
    case "party":
      return completeTaskSimple({
        taskId: row.id,
        remarks,
        madeByUserId: currentUserId,
        madeByName: currentUserName,
      });
    case "mis":
      return updateMISTaskStatus(
        row.id,
        "Completed",
        remarks || null,
        row.planned_date || null,
        currentUserId,
        currentUserName
      );
    default:
      throw new Error(`Unsupported task source: ${row.source}`);
  }
}

/** Complete multiple PC rows in small batches; returns { succeeded, failed }. */
export async function completePcTasksBulk(
  rows,
  currentUserId = null,
  currentUserName = null,
  chunkSize = 5
) {
  const pending = (rows || []).filter(canAdminComplete);
  const succeeded = [];
  const failed = [];
  for (let i = 0; i < pending.length; i += chunkSize) {
    const batch = pending.slice(i, i + chunkSize);
    const results = await Promise.allSettled(
      batch.map((r) => completePcTask(r, currentUserId, currentUserName))
    );
    results.forEach((res, idx) => {
      const row = batch[idx];
      if (res.status === "fulfilled") succeeded.push(row);
      else failed.push({ row, error: res.reason });
    });
  }
  return { succeeded, failed };
}
