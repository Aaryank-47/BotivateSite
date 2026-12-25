// ============================================================================
// leaveApi.js
// Leave Application (apply from Profile Page), Leave Approvals (admin page) and
// Task Transfer of the tasks that fall in a person's leave period.
// Tables: leave_applications, leave_task_transfers (see migration_leave_applications.sql)
// ============================================================================
import supabase from "../supabaseClient";
import { fetchTasksWithSubtasks } from "./schemaApi";
import { requestCountsRefresh } from "../utils/sidebarCounts";

export const LEAVE_REQUEST_TYPES = ["Full Day", "Half Day"];
export const LEAVE_STATUSES = ["Pending", "Approved", "Rejected", "Cancelled"];

/* ---------------------------- date helpers ---------------------------- */
const pad = (n) => String(n).padStart(2, "0");
export const toDateKey = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayKey = () => toDateKey(new Date());
const dayOf = (v) => (v ? String(v).slice(0, 10) : "");

/** Working days between two YYYY-MM-DD dates (inclusive), Sundays excluded. */
export const countLeaveDays = (start, end, requestType = "Full Day") => {
  if (!start) return 0;
  if (requestType === "Half Day") return 0.5;
  if (!end || end < start) return 0;
  let n = 0;
  const d = new Date(`${start}T00:00:00`);
  const last = new Date(`${end}T00:00:00`);
  while (d <= last) {
    if (d.getDay() !== 0) n += 1;
    d.setDate(d.getDate() + 1);
  }
  return n;
};

export const formatLeaveDate = (v) => {
  const s = dayOf(v);
  if (!s) return "—";
  return new Date(`${s}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

/** Logged-in user's numeric id, same resolution order as the other dashboard pages. */
export const resolveUserId = (user, userFilterData) => {
  const fromProps =
    userFilterData?.userId ?? userFilterData?.id ?? user?.userId ?? user?.id ?? null;
  if (fromProps != null && fromProps !== "") return Number(fromProps);
  try {
    const raw = sessionStorage.getItem("userSession") || localStorage.getItem("userData");
    if (raw) {
      const p = JSON.parse(raw);
      const id = p?.filterData?.userId ?? p?.filterData?.id ?? p?.userId ?? p?.id ?? null;
      if (id != null && id !== "") return Number(id);
    }
  } catch {
    /* ignore */
  }
  return null;
};

const missingTable = (error) =>
  error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|could not find the table/i.test(error.message || ""));

const tableError = (error) =>
  missingTable(error)
    ? new Error(
        "Leave tables are not set up yet. Please run migration_leave_applications.sql in Supabase."
      )
    : error;

/* ------------------------------ people ------------------------------ */

/** "Senior Name For Approval" dropdown: active admin / superadmin / HOD accounts. */
export const fetchLeaveApprovers = async () => {
  const { data, error } = await supabase
    .from("users")
    .select("id, name, username, role")
    .eq("is_active", true)
    .in("role", ["admin", "superadmin", "hod"])
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

/** People a task can be transferred to: active employees + admins. */
export const fetchTransferTargets = async () => {
  const { data, error } = await supabase
    .from("users")
    .select("id, name, username, role")
    .eq("is_active", true)
    .in("role", ["employee", "admin", "hod"])
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

/* -------------------------- leave applications -------------------------- */

const LEAVE_SELECT = `
  *,
  applicant:users!leave_applications_user_id_fkey ( id, name, username, role ),
  approver:users!leave_applications_approver_id_fkey ( id, name, username ),
  decided_by:users!leave_applications_approved_by_fkey ( id, name, username )
`;

export const createLeaveApplication = async ({
  userId,
  employeeName,
  requestType,
  startDate,
  endDate,
  numberOfDays,
  reason,
  approverId,
}) => {
  if (!userId) throw new Error("Could not find your user id. Please log in again.");
  const end = requestType === "Half Day" ? startDate : endDate;
  const row = {
    user_id: userId,
    employee_name: String(employeeName || "").trim(),
    request_type: requestType,
    start_date: startDate,
    end_date: end,
    number_of_days: Number(numberOfDays),
    reason: String(reason || "").trim(),
    approver_id: approverId ? Number(approverId) : null,
    status: "Pending",
  };
  const { data, error } = await supabase
    .from("leave_applications")
    .insert(row)
    .select("*")
    .single();
  if (error) throw tableError(error);
  return data;
};

export const fetchMyLeaves = async (userId) => {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("leave_applications")
    .select(LEAVE_SELECT)
    .eq("user_id", userId)
    .order("start_date", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw tableError(error);
  return data || [];
};

export const fetchLeaveApplications = async () => {
  const { data, error } = await supabase
    .from("leave_applications")
    .select(LEAVE_SELECT)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(2000);
  if (error) throw tableError(error);
  return data || [];
};

export const setLeaveStatus = async (id, status, { decidedBy = null, remarks = null } = {}) => {
  const patch = { status };
  if (status === "Approved" || status === "Rejected") {
    patch.approved_by = decidedBy;
    patch.approved_at = new Date().toISOString();
  }
  if (remarks != null) patch.admin_remarks = String(remarks).trim() || null;
  const { data, error } = await supabase
    .from("leave_applications")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw tableError(error);
  return data;
};

/** Applicant cancels their own request while it is still Pending. */
export const cancelMyLeave = async (id) => {
  const { error } = await supabase
    .from("leave_applications")
    .update({ status: "Cancelled" })
    .eq("id", id)
    .eq("status", "Pending");
  if (error) throw tableError(error);
};

/** leave_id → number of tasks already transferred. */
export const fetchTransferCounts = async (leaveIds = []) => {
  if (!leaveIds.length) return {};
  const { data, error } = await supabase
    .from("leave_task_transfers")
    .select("leave_id")
    .in("leave_id", leaveIds);
  if (error) return {};
  const out = {};
  (data || []).forEach((r) => {
    out[r.leave_id] = (out[r.leave_id] || 0) + 1;
  });
  return out;
};

export const fetchTransfersForLeave = async (leaveId) => {
  const { data, error } = await supabase
    .from("leave_task_transfers")
    .select(
      `*, to_user:users!leave_task_transfers_to_user_id_fkey ( id, name, username ),
          by_user:users!leave_task_transfers_transferred_by_fkey ( id, name, username )`
    )
    .eq("leave_id", leaveId)
    .order("transferred_at", { ascending: false });
  if (error) return [];
  return data || [];
};

/* ------------------------ tasks in the leave period ------------------------ */

export const TASK_SOURCE_LABELS = {
  party: "Party Task",
  subtask: "Party Sub-task",
  delegation: "Delegation",
  checklist: "Checklist",
  weekly_call: "Weekly Call",
  mis: "MIS",
};

/** systems id → { systemName, partyName } (party = the company login that owns the system). */
const lookupSystems = async (systemIds) => {
  const ids = [...new Set(systemIds.filter(Boolean).map(Number))];
  const map = new Map();
  if (!ids.length) return map;
  const { data: sys } = await supabase
    .from("systems")
    .select("id, name, company_id")
    .in("id", ids);
  const companyIds = [...new Set((sys || []).map((s) => s.company_id).filter(Boolean))];
  let companies = new Map();
  if (companyIds.length) {
    const { data: cos } = await supabase
      .from("users")
      .select("id, name, company_name")
      .in("id", companyIds);
    companies = new Map((cos || []).map((c) => [Number(c.id), c.company_name || c.name]));
  }
  (sys || []).forEach((s) =>
    map.set(Number(s.id), {
      systemName: s.name,
      partyName: companies.get(Number(s.company_id)) || null,
    })
  );
  return map;
};

/**
 * Every open task of `userId` that is due on or before the leave's last day:
 *   - inLeave: due between start_date and end_date (the leave window)
 *   - overdue: due before the leave starts and still open (would stay stuck too)
 * Recurring tasks (checklist / weekly call / MIS) are listed per date, only for dates
 * inside the leave window that the occurrence sync has already generated.
 *
 * Returns { tasks, warnings }. Each task:
 *   { key, source, id, ref, title, party, system, dueDate, status, bucket, field }
 */
export const fetchTasksForLeave = async ({ userId, userNames = [], startDate, endDate }) => {
  const uid = Number(userId);
  const tasks = [];
  const warnings = [];
  const names = userNames.filter(Boolean).map((n) => String(n).trim().toLowerCase());
  const bucketOf = (due) => (due && due < startDate ? "overdue" : "inLeave");
  const endTs = `${endDate}T23:59:59`;

  const safe = async (label, fn) => {
    try {
      await fn();
    } catch (e) {
      console.error(`leave tasks (${label})`, e);
      warnings.push(`${label}: ${e?.message || "could not load"}`);
    }
  };

  await Promise.all([
    /* 1. Party tasks + sub-tasks (user_tasks / task_subtasks) */
    safe("Party tasks", async () => {
      const rows = await fetchTasksWithSubtasks(
        `id, task_no, description_of_work, type_of_work, expected_date_to_close, status,
         assigned_member_1, assigned_member_2, system_id,
         company:users!user_tasks_company_id_fkey ( id, name, company_name ),
         systems ( id, name )`,
        (q) =>
          q
            .or(`assigned_member_1.eq.${uid},assigned_member_2.eq.${uid}`)
            .in("status", ["Pending", "In Progress", "On Hold"])
            .lte("expected_date_to_close", endTs)
      );
      rows.forEach((r) => {
        const due = dayOf(r.expected_date_to_close);
        const field =
          Number(r.assigned_member_1) === uid ? "assigned_member_1" : "assigned_member_2";
        tasks.push({
          key: `${r.is_subtask ? "subtask" : "party"}-${r.id}`,
          source: r.is_subtask ? "subtask" : "party",
          id: r.id,
          ref: r.task_no || `#${r.id}`,
          title: r.description_of_work || r.type_of_work || "Task",
          workType: r.type_of_work || null,
          party: r.company?.company_name || r.company?.name || "—",
          system: r.systems?.name || null,
          dueDate: due,
          status: r.status,
          bucket: bucketOf(due),
          field,
          role: field === "assigned_member_1" ? "Member 1" : "Member 2",
          raw: r,
        });
      });
    }),

    /* 2. Delegation */
    safe("Delegation", async () => {
      const { data, error } = await supabase
        .from("delegated_tasks")
        .select("*")
        .eq("assigned_to", uid)
        .neq("status", "Completed");
      if (error) throw error;
      const rows = (data || []).filter((r) => {
        const due = dayOf(r.new_target_date || r.target_date);
        return due && due <= endDate;
      });
      const sysMap = await lookupSystems(rows.map((r) => r.system_id));
      rows.forEach((r) => {
        const due = dayOf(r.new_target_date || r.target_date);
        const sys = r.system_id ? sysMap.get(Number(r.system_id)) : null;
        tasks.push({
          key: `delegation-${r.id}`,
          source: "delegation",
          id: r.id,
          ref: r.serial_number || `DLG #${r.id}`,
          title: r.task_details || "Delegated task",
          party: sys?.partyName || r.category || "Internal",
          system: sys?.systemName || null,
          dueDate: due,
          status: r.status,
          bucket: bucketOf(due),
          field: "assigned_to",
          raw: r,
        });
      });
    }),

    /* 3. Checklist occurrences in the leave window */
    safe("Checklist", async () => {
      const { data, error } = await supabase
        .from("checklist_occurrences")
        .select("*, checklist:checklist_tasks!checklist_task_id(*)")
        .gte("due_date", startDate)
        .lte("due_date", endDate)
        .neq("status", "Completed");
      if (error) throw error;
      const rows = (data || []).filter((o) => {
        const tpl = o.checklist || {};
        if (tpl.is_active === false) return false;
        return Number(o.assigned_to ?? tpl.assigned_to) === uid;
      });
      const sysMap = await lookupSystems(rows.map((o) => o.checklist?.system_id));
      rows.forEach((o) => {
        const tpl = o.checklist || {};
        const sys = tpl.system_id ? sysMap.get(Number(tpl.system_id)) : null;
        const due = dayOf(o.due_date);
        tasks.push({
          key: `checklist-${o.id}`,
          source: "checklist",
          id: o.id,
          ref: `CL #${o.checklist_task_id ?? o.id}`,
          title: tpl.task_name || tpl.description || "Checklist task",
          party: sys?.partyName || tpl.task_type || "Internal",
          system: sys?.systemName || null,
          dueDate: due,
          status: o.status || "Pending",
          bucket: bucketOf(due),
          field: "assigned_to",
          recurring: true,
          raw: o,
        });
      });
    }),

    /* 4. Weekly call occurrences in the leave window */
    safe("Weekly calls", async () => {
      const { data, error } = await supabase
        .from("weekly_call_occurrences")
        .select("*, weekly_call:weekly_calls!weekly_call_id(*)")
        .gte("due_date", startDate)
        .lte("due_date", endDate)
        .neq("status", "Completed");
      if (error) throw error;
      (data || []).forEach((o) => {
        const tpl = o.weekly_call || {};
        if (tpl.is_active === false) return;
        const pid = o.calling_person_id ?? tpl.calling_person_id ?? null;
        const mine =
          pid != null
            ? Number(pid) === uid
            : names.includes(String(tpl.calling_person_name || "").trim().toLowerCase());
        if (!mine) return;
        const due = dayOf(o.due_date);
        tasks.push({
          key: `weekly_call-${o.id}`,
          source: "weekly_call",
          id: o.id,
          ref: `WC #${o.weekly_call_id ?? o.id}`,
          title: tpl.task_description || `Call ${tpl.responsible_person || ""}`.trim(),
          party: tpl.party_name || "—",
          system: null,
          dueDate: due,
          status: o.status || "Pending",
          bucket: bucketOf(due),
          field: "calling_person_id",
          recurring: true,
          raw: o,
        });
      });
    }),

    /* 5. MIS occurrences in the leave window */
    safe("MIS", async () => {
      const { data, error } = await supabase
        .from("mis_task_occurrences")
        .select("*")
        .gte("due_date", startDate)
        .lte("due_date", endDate)
        .neq("status", "Completed");
      if (error) throw error;
      const occ = data || [];
      const tplIds = [...new Set(occ.map((o) => o.mis_task_id).filter(Boolean))];
      const { data: tpls } = tplIds.length
        ? await supabase.from("mis_tasks").select("*").in("id", tplIds)
        : { data: [] };
      const tplMap = new Map((tpls || []).map((t) => [Number(t.id), t]));
      const orderIds = [
        ...new Set(
          occ
            .map((o) => o.order_id ?? tplMap.get(Number(o.mis_task_id))?.order_id)
            .filter(Boolean)
        ),
      ];
      const { data: ords } = orderIds.length
        ? await supabase
            .from("orders")
            .select("id, serial_number, party_name, mis_id")
            .in("id", orderIds)
        : { data: [] };
      const ordMap = new Map((ords || []).map((o) => [Number(o.id), o]));
      const companyIds = [...new Set(occ.map((o) => o.company_id).filter(Boolean))];
      const { data: comps } = companyIds.length
        ? await supabase.from("users").select("id, name, company_name").in("id", companyIds)
        : { data: [] };
      const compMap = new Map((comps || []).map((c) => [Number(c.id), c.company_name || c.name]));
      occ.forEach((o) => {
        const tpl = tplMap.get(Number(o.mis_task_id)) || {};
        if (tpl.is_active === false) return;
        const order = ordMap.get(Number(o.order_id ?? tpl.order_id)) || null;
        const eff = o.assigned_user_id ?? tpl.assigned_user_id ?? order?.mis_id ?? null;
        if (Number(eff) !== uid) return;
        const due = dayOf(o.due_date);
        tasks.push({
          key: `mis-${o.id}`,
          source: "mis",
          id: o.id,
          ref: order?.serial_number || `MIS #${o.mis_task_id ?? o.id}`,
          title: tpl.task_name || tpl.description || "MIS task",
          party: order?.party_name || compMap.get(Number(o.company_id)) || "—",
          system: null,
          dueDate: due,
          status: o.status || "Pending",
          bucket: bucketOf(due),
          field: "assigned_user_id",
          recurring: true,
          raw: o,
        });
      });
    }),
  ]);

  tasks.sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  return { tasks, warnings };
};

/* ------------------------------ transfer ------------------------------ */

const TABLE_OF = {
  party: "user_tasks",
  subtask: "task_subtasks",
  delegation: "delegated_tasks",
  checklist: "checklist_occurrences",
  weekly_call: "weekly_call_occurrences",
  mis: "mis_task_occurrences",
};

/**
 * Moves each task from `fromUserId` to `toUserId` and logs it in leave_task_transfers.
 * Returns { done: task[], failed: [{ task, error }] }.
 */
export const transferLeaveTasks = async ({ leaveId, tasks, fromUserId, toUserId, byUserId }) => {
  const to = Number(toUserId);
  const from = Number(fromUserId);
  if (!to) throw new Error("Choose the person to transfer the tasks to.");
  if (to === from) throw new Error("Tasks cannot be transferred to the same person.");

  const done = [];
  const failed = [];

  for (const t of tasks) {
    try {
      let patch = { [t.field]: to };
      // Party task: never leave the same person in both member slots
      if (t.source === "party" || t.source === "subtask") {
        const other = t.field === "assigned_member_1" ? "assigned_member_2" : "assigned_member_1";
        if (Number(t.raw?.[other]) === to) {
          patch =
            t.field === "assigned_member_1"
              ? { assigned_member_1: to, assigned_member_2: null }
              : { assigned_member_2: null };
        }
      }
      let q = supabase.from(TABLE_OF[t.source]).update(patch).eq("id", t.id);
      // only move it if it is still assigned to the person on leave
      if (t.source === "party" || t.source === "subtask" || t.source === "delegation") {
        q = q.eq(t.field, from);
      }
      const { data, error } = await q.select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Task was already changed by someone else.");
      done.push(t);
    } catch (e) {
      failed.push({ task: t, error: e?.message || String(e) });
    }
  }

  if (done.length) {
    const log = done.map((t) => ({
      leave_id: leaveId || null,
      task_source: t.source,
      task_id: t.id,
      task_ref: String(t.ref || "").slice(0, 200),
      party_name: t.party && t.party !== "—" ? t.party : null,
      due_date: t.dueDate || null,
      field_changed: t.field,
      from_user_id: from,
      to_user_id: to,
      transferred_by: byUserId || null,
    }));
    const { error } = await supabase.from("leave_task_transfers").insert(log);
    if (error) console.warn("leave_task_transfers log failed:", error.message);
    try {
      requestCountsRefresh({});
    } catch {
      /* ignore */
    }
  }

  return { done, failed };
};

/**
 * Hands tasks back to the person who was on leave once the leave period is over
 * (open tasks only). Runs in the DB (pg_cron every 30 min); this is a fallback
 * trigger from the app. See migration_leave_auto_return.sql. Never throws.
 */
export const returnLeaveTasks = async () => {
  try {
    const { data, error } = await supabase.rpc("return_leave_tasks");
    if (error) return null;
    const res = Array.isArray(data) ? data[0] : data;
    if (res?.returned > 0) {
      try {
        requestCountsRefresh({});
      } catch {
        /* ignore */
      }
    }
    return res || null;
  } catch {
    return null;
  }
};
