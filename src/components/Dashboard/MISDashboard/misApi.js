/**
 * MIS Dashboard — Supabase reads/writes.
 * Sources are only READ. The three mis_* tables come from migration_mis_dashboard.sql; when that
 * migration has not been run, the dashboard still works and the history features say so.
 */
import supabase from "../../../supabaseClient";
import { syncTaskOccurrences, fetchStageRows } from "../../../services/schemaApi";
import { pageAllOrThrow } from "../../../utils/pageAll";
import { ASSIGN_CATEGORIES, CHETAN_ROWS, pagesOf, toDate } from "./misCalc";

// PostgREST caps one response at 1000 rows; pages are fetched in parallel
const pageAll = (build) => pageAllOrThrow(build);

/** Postgres "relation does not exist" / PostgREST "table not in schema cache". */
export const isMissingTable = (err) =>
  !!err && (err.code === "42P01" || err.code === "PGRST205" || /does not exist|schema cache/i.test(err.message || ""));

// must be values of user_role_enum ("user" exists only in the frontend session, not in the DB)
export const MIS_ROLES = ["employee", "admin", "hod"];

/** Chetan and admin-role users get no "Assign …" rows. */
const hidesAssignRows = (user, chetanId) => Number(user.id) === chetanId || String(user.role || "").trim().toLowerCase() === "admin";

/** People the MIS tracks (active employees / admins / HODs) with their department. */
export const fetchMisPeople = async () => {
  let res = await supabase
    .from("users")
    .select("id, name, username, role, permission, department, is_active, dept:departments!department_id(id, name)")
    .in("role", MIS_ROLES)
    .eq("is_active", true)
    .order("name", { ascending: true });
  if (res.error) {
    res = await supabase
      .from("users")
      .select("*")
      .in("role", MIS_ROLES)
      .eq("is_active", true)
      .order("name", { ascending: true });
  }
  if (res.error) throw res.error;
  const users = res.data || [];
  // the stage owners always see the rows of their stages and assign pages, whatever their permissions
  const chetanId = findUserId(users, STAGE_OWNER_NAMES.chetan);
  const khushiId = findUserId(users, STAGE_OWNER_NAMES.khushi);
  return users.map((u) => {
    const pages = new Set(Number(u.id) === chetanId ? CHETAN_ROWS : pagesOf(u.role, u.permission));
    if (Number(u.id) === khushiId) {
      pages.add("Inform To Customer");
    }
    // Khushi never assigns work, so no "Assign …" rows for them either
    if (Number(u.id) === khushiId || hidesAssignRows(u, chetanId)) {
      for (const c of ASSIGN_CATEGORIES) pages.delete(c);
    }
    return {
      id: Number(u.id),
      name: u.name || u.username || `User ${u.id}`,
      username: u.username || "",
      role: u.role,
      department: u.dept?.name || u.department || "General",
      pages: [...pages],
    };
  });
};

// Embedding company / system joins made PostgREST build very large JSON; plain rows plus
// two small lookups (attached below) are much lighter and faster.
const MAIN_SELECT = "*";
const SUB_SELECT = "*";

const TESTING_SELECT = `id, task_id, subtask_id, tester_id, tester_type, expected_testing_date, assigned_at,
  created_at, updated_at, test_status, tested_at, type_of_product,
  task:user_tasks!task_testing_task_id_fkey ( task_no ),
  subtask:task_subtasks!task_testing_subtask_id_fkey ( task_no ),
  company:users!task_testing_company_id_fkey ( id, name, company_name ),
  system:systems!task_testing_system_id_fkey ( id, name )`;

// Pipeline stages are owned by one person each (the work belongs to them until it is done):
// Task Table assigning + Assign Tester + Approval For Delivery -> Chetan, Inform To Customer -> Khushi.
export const STAGE_OWNER_NAMES = { chetan: "chetan", khushi: "khushi" };

const findUserId = (users, first) => {
  const hit = users.find((u) => String(u.name || "").trim().toLowerCase().split(/\s+/)[0] === first)
    || users.find((u) => String(u.username || "").trim().toLowerCase().startsWith(first));
  return hit ? Number(hit.id) : null;
};

/**
 * Loads every work source. `onlyUserId` restricts to one person (non-admins).
 * A source that fails is skipped and reported in `warnings`, so one broken table never
 * blanks the whole dashboard.
 */
export const fetchMisSources = async ({ onlyUserId = null } = {}) => {
  const own = (q, col) => (onlyUserId ? q.eq(col, onlyUserId) : q);
  const warnings = [];
  const safe = async (label, fn) => {
    try {
      return await fn();
    } catch (e) {
      console.warn(`MIS: ${label} skipped`, e);
      warnings.push(`${label}: ${e?.message || e}`);
      return [];
    }
  };

  // one shared read of users (company names for tasks + caller names for weekly calls) and systems
  const lookupsP = Promise.all([
    pageAll(() => supabase.from("users").select("id, name, username, company_name, role").order("id", { ascending: true })).catch(() => []),
    pageAll(() => supabase.from("systems").select("id, name").order("id", { ascending: true })).catch(() => []),
  ]);
  const withLookups = async (rows) => {
    const [users, systems] = await lookupsP;
    const userBy = new Map(users.map((u) => [String(u.id), u]));
    const sysBy = new Map(systems.map((x) => [String(x.id), x]));
    return rows.map((r) => {
      const c = r.company_id != null ? userBy.get(String(r.company_id)) : null;
      const sy = r.system_id != null ? sysBy.get(String(r.system_id)) : null;
      return {
        ...r,
        company: c ? { id: c.id, name: c.name, company_name: c.company_name } : null,
        systems: sy ? { id: sy.id, name: sy.name } : null,
      };
    });
  };

  const [mainTasks, issueTasks, testing, delegations, checklist, weeklyCalls, misTasks] = await Promise.all([
    safe("Tasks", async () =>
      withLookups(
        await pageAll(() => own(supabase.from("user_tasks").select(MAIN_SELECT), "assigned_member_1").order("id", { ascending: true }))
      )
    ),
    safe("Issue tasks", async () =>
      withLookups(
        await pageAll(() => own(supabase.from("task_subtasks").select(SUB_SELECT), "assigned_member_1").order("id", { ascending: true }))
      )
    ),
    safe("Testing", () =>
      pageAll(() =>
        own(supabase.from("task_testing").select(TESTING_SELECT).not("tester_id", "is", null), "tester_id").order("id", {
          ascending: true,
        })
      )
    ),
    safe("Delegation", () =>
      pageAll(() => own(supabase.from("delegated_tasks").select("*"), "assigned_to").order("id", { ascending: true }))
    ),
    safe("Checklist", async () => {
      await syncTaskOccurrences().catch(() => {});
      const rows = await pageAll(() =>
        own(
          supabase
            .from("checklist_occurrences")
            .select(
              "id, checklist_task_id, assigned_to, due_date, status, completed_at, updated_at, created_at, checklist:checklist_tasks!checklist_task_id ( task_name, name, assigned_to, is_active, task_time )"
            ),
          "assigned_to"
        ).order("id", { ascending: true })
      );
      return rows
        .filter((o) => o.checklist?.is_active !== false || String(o.status || "").toLowerCase() === "completed")
        .map((o) => ({
          id: o.id,
          occurrence_id: o.id,
          is_occurrence: true,
          checklist_task_id: o.checklist_task_id,
          assigned_to: o.assigned_to ?? o.checklist?.assigned_to ?? null,
          due_date: o.due_date ? String(o.due_date).slice(0, 10) : null,
          status: o.status || "Pending",
          completed_at: o.completed_at,
          updated_at: o.updated_at,
          task_name: o.checklist?.task_name || o.checklist?.name || "Checklist task",
          task_time: o.checklist?.task_time || null,
        }));
    }),
    safe("Weekly calls", async () => {
      await syncTaskOccurrences().catch(() => {});
      const [rows, people] = await Promise.all([
        pageAll(() =>
          supabase
            .from("weekly_call_occurrences")
            .select(
              "id, weekly_call_id, calling_person_id, due_date, status, completed_at, updated_at, created_at, weekly_call:weekly_calls!weekly_call_id ( task_description, responsible_person, party_name, calling_person_id, calling_person_name, is_active )"
            )
            .order("id", { ascending: true })
        ),
        // older templates name the caller instead of storing calling_person_id
        lookupsP.then(([users]) => users),
      ]);
      const idByName = new Map();
      for (const u of people) {
        for (const n of [u.name, u.username]) {
          const k = String(n || "").trim().toLowerCase();
          if (k && !idByName.has(k)) idByName.set(k, Number(u.id));
        }
      }
      return rows
        .filter((o) => o.weekly_call?.is_active !== false || String(o.status || "").toLowerCase() === "completed")
        .map((o) => {
          const tpl = o.weekly_call || {};
          const owner =
            o.calling_person_id ??
            tpl.calling_person_id ??
            idByName.get(String(tpl.calling_person_name || "").trim().toLowerCase()) ??
            null;
          return {
            id: o.id,
            weekly_call_id: o.weekly_call_id,
            assigned_to: owner,
            due_date: o.due_date ? String(o.due_date).slice(0, 10) : null,
            status: o.status || "Pending",
            completed_at: o.completed_at,
            updated_at: o.updated_at,
            task_name: tpl.task_description || `Call ${tpl.responsible_person || ""}`.trim() || "Weekly call",
            party: tpl.party_name || "",
          };
        })
        .filter((r) => !onlyUserId || Number(r.assigned_to) === Number(onlyUserId));
    }),
    safe("MIS tasks", async () => {
      await syncTaskOccurrences().catch(() => {});
      const base =
        "id, mis_task_id, assigned_user_id, due_date, status, completed_at, updated_at, created_at, mis_task:mis_tasks!mis_task_id ( task_name, description, assigned_user_id, is_active )";
      const load = (select) =>
        pageAll(() =>
          own(supabase.from("mis_task_occurrences").select(select), "assigned_user_id").order("id", { ascending: true })
        );
      // order_id / company_id are missing on older schemas: fall back to the rows without them
      const withOrder = `${base}, order:orders!order_id ( serial_number, party_name )`;
      const rows = await load(`${withOrder}, company_id`)
        .catch(() => load(withOrder))
        .catch(() => load(base));
      const [users] = await lookupsP;
      const userBy = new Map(users.map((u) => [String(u.id), u]));
      return rows
        .filter((o) => o.mis_task?.is_active !== false || String(o.status || "").toLowerCase() === "completed")
        .map((o) => ({
          id: o.id,
          mis_task_id: o.mis_task_id,
          // the person doing this date's work (handover moves assigned_user_id)
          assigned_to: o.assigned_user_id ?? o.mis_task?.assigned_user_id ?? null,
          due_date: o.due_date ? String(o.due_date).slice(0, 10) : null,
          status: o.status || "Pending",
          completed_at: o.completed_at,
          updated_at: o.updated_at,
          task_name: o.mis_task?.task_name || o.mis_task?.description || "MIS task",
          order_ref: o.order?.serial_number || "",
          party:
            o.order?.party_name ||
            userBy.get(String(o.company_id))?.company_name ||
            userBy.get(String(o.company_id))?.name ||
            "",
        }));
    }),
  ]);

  const stages = await safe("Stages", async () => {
    const [users] = await lookupsP;
    const chetanId = findUserId(users, STAGE_OWNER_NAMES.chetan);
    const khushiId = findUserId(users, STAGE_OWNER_NAMES.khushi);
    const wants = (id) => id != null && (!onlyUserId || Number(onlyUserId) === id);
    const out = [];
    if (wants(chetanId)) {
      // Task Table: every task waits for Chetan until it is handed to someone
      const taskRows = onlyUserId
        ? await pageAll(() =>
            supabase
              .from("user_tasks")
              .select("id, task_no, status, assigned_member_1, assigned_at, given_date, created_at, updated_at, description_of_work, company_id")
              .order("id", { ascending: true })
          )
        : mainTasks;
      for (const r of taskRows) out.push({ stage: "task", ownerId: chetanId, row: r });
    }
    if (wants(chetanId) || wants(khushiId)) {
      const { assign, approval, inform } = await fetchStageRows();
      if (wants(chetanId)) {
        for (const r of assign) out.push({ stage: "assign", ownerId: chetanId, row: r });
        for (const r of approval) out.push({ stage: "approval", ownerId: chetanId, row: r });
      }
      if (wants(khushiId)) for (const r of inform) out.push({ stage: "inform", ownerId: khushiId, row: r });
    }
    return out;
  });

  // who assigned what (the "Assign …" pages)
  const assignedRows = (label, table, byCol, toRecord) =>
    safe(label, async () => {
      const [rows, [users]] = await Promise.all([
        pageAll(() => own(supabase.from(table).select("*").not(byCol, "is", null), byCol).order("id", { ascending: true })),
        lookupsP,
      ]);
      const names = new Map(users.map((u) => [String(u.id), u.name || u.username]));
      const nameOf = (id) => (id == null ? "" : names.get(String(id)) || "");
      return rows.map((r) => ({ key: `${table}:${r.id}`, ownerId: Number(r[byCol]), at: toDate(r.created_at), ...toRecord(r, nameOf) }));
    });
  const [dlg, chk, calls, mis] = await Promise.all([
    assignedRows("Assigned delegations", "delegated_tasks", "assigned_by", (r, nameOf) => ({
      category: "Assign Delegation",
      ref: r.serial_number || `DLG-${r.id}`,
      label: String(r.task_details || "").replace(/\[(Target Time|Category):[^\]]*\]/gi, "").trim(),
      to: nameOf(r.assigned_to),
    })),
    assignedRows("Assigned checklists", "checklist_tasks", "assigned_by", (r, nameOf) => ({
      category: "Assign Checklist",
      ref: `CHK-${r.id}`,
      label: r.task_name || r.name || "",
      to: nameOf(r.assigned_to),
    })),
    assignedRows("Assigned weekly calls", "weekly_calls", "assigned_by", (r, nameOf) => ({
      category: "Assign Weekly Calls",
      ref: `WC-${r.id}`,
      label: [r.party_name, r.task_description || r.responsible_person].filter(Boolean).join(" · "),
      to: nameOf(r.calling_person_id) || r.calling_person_name || "",
    })),
    assignedRows("Assigned MIS tasks", "mis_tasks", "created_by", (r, nameOf) => ({
      category: "Assign MIS Task",
      ref: `MIS-${r.id}`,
      label: [r.task_name, r.day_name].filter(Boolean).join(" · "),
      to: nameOf(r.assigned_user_id),
    })),
  ]);
  // one MIS task is copied to every order (also to later ones): list each definition once, when
  // first added, with everyone who got a copy
  const firstMis = new Map();
  for (const r of mis) {
    const first = firstMis.get(r.label) || { ...r, people: new Set() };
    if (r.to) first.people.add(r.to);
    firstMis.set(r.label, first);
  }
  const misOnce = [...firstMis.values()].map(({ people, ...r }) => ({ ...r, to: [...people].join(", ") }));
  // drop their records too, or a row with numbers would still show up
  const [allUsers] = await lookupsP;
  const chetanId = findUserId(allUsers, STAGE_OWNER_NAMES.chetan);
  const hidden = new Set(allUsers.filter((u) => hidesAssignRows(u, chetanId)).map((u) => Number(u.id)));
  const assignments = [...dlg, ...chk, ...calls, ...misOnce].filter((a) => !hidden.has(a.ownerId));

  return { mainTasks, issueTasks, testing, delegations, checklist, weeklyCalls, misTasks, stages, assignments, warnings };
};

// ─── Commitments ────────────────────────────────────────────────────────────

/**
 * Latest commitment per employee for a period type, made BEFORE `beforeDate` (the start of the
 * period on screen), so the "Last period · Commitment" columns show what was promised for it.
 * A MANUAL row wins over an AUTO row of the same period.
 * Returns { map: Map<employeeId, row>, missing: boolean }.
 */
export const fetchLatestCommitments = async (periodType, beforeDate) => {
  let q = supabase
    .from("mis_commitments")
    .select("*")
    .eq("period_type", periodType)
    .order("date_start", { ascending: false })
    .order("id", { ascending: false })
    .limit(2000);
  if (beforeDate) q = q.lt("date_start", beforeDate);
  const { data, error } = await q;
  if (error) {
    if (isMissingTable(error)) return { map: new Map(), missing: true };
    throw error;
  }
  const map = new Map();
  for (const r of data || []) {
    const k = Number(r.employee_id);
    const cur = map.get(k);
    if (!cur) map.set(k, r);
    else if (cur.date_start === r.date_start && cur.source === "AUTO" && r.source === "MANUAL") map.set(k, r);
  }
  return { map, missing: false };
};

const commitmentRow = (r, period, extra) => ({
  employee_id: r.id,
  period_type: period.type,
  date_start: period.from,
  date_end: period.to,
  target: r.target,
  actual_done: r.done,
  pct_not_done: r.pctNotDone ?? 0,
  pct_late: r.pctLate ?? 0,
  pending: r.pending,
  all_pending: r.allPending,
  revised: r.revised,
  issues: r.issuesRaised,
  ...extra,
});

/**
 * Manual submit. `entries` = [{ row, plannedNotDone, plannedLate, commitment }].
 * Freezes the on-screen numbers, and removes the AUTO row of the same period (manual wins).
 */
export const submitCommitments = async (entries, period, createdBy) => {
  const rows = entries.map((e) =>
    commitmentRow(e.row, period, {
      source: "MANUAL",
      planned_not_done: Math.max(0, Math.min(100, Number(e.plannedNotDone) || 0)),
      planned_late: Math.max(0, Math.min(100, Number(e.plannedLate) || 0)),
      commitment: String(e.commitment || "").trim() || null,
      created_by: createdBy || null,
    })
  );
  const { error } = await supabase.from("mis_commitments").insert(rows);
  if (error) throw error;
  const ids = rows.map((r) => r.employee_id);
  await supabase
    .from("mis_commitments")
    .delete()
    .eq("source", "AUTO")
    .eq("period_type", period.type)
    .eq("date_start", period.from)
    .in("employee_id", ids);
};

export const fetchCommitmentHistory = async () => {
  const { data, error } = await supabase
    .from("mis_commitments")
    .select("*, employee:users!mis_commitments_employee_id_fkey ( id, name, username )")
    .order("date_start", { ascending: false })
    .order("id", { ascending: false })
    .limit(2000);
  if (error) {
    if (isMissingTable(error)) return { rows: [], missing: true };
    throw error;
  }
  return { rows: data || [], missing: false };
};

export const deleteCommitment = async (id) => {
  const { error } = await supabase.from("mis_commitments").delete().eq("id", id);
  if (error) throw error;
};

// ─── Snapshots ──────────────────────────────────────────────────────────────

/** Was the period saved after it ended? null when the history table is missing. */
export const hasFinalSnapshot = async (periodType, { from, to }) => {
  const { count, error } = await supabase
    .from("mis_period_snapshots")
    .select("id", { count: "exact", head: true })
    .eq("period_type", periodType)
    .eq("date_start", from)
    .gt("captured_at", toDate(to, { endOfDay: true }).toISOString());
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return (count || 0) > 0;
};

/** Saves rows for a period (saving the same period again overwrites it). */
export const captureSnapshot = async (rows, period, capturedBy) => {
  const payload = rows.map((r) => ({
    employee_id: r.id,
    period_type: period.type,
    date_start: period.from,
    date_end: period.to,
    employee_name: r.name,
    department: r.department,
    target: r.target,
    actual_done: r.done,
    late: r.late,
    pct_done: r.pctDone,
    pct_on_time: r.pctOnTime,
    pending: r.pending,
    all_pending: r.allPending,
    revised: r.revised,
    issues: r.issuesRaised,
    breakdown: Object.fromEntries(
      Object.entries(r.byCategory || {}).map(([k, v]) => [k, { target: v.target, done: v.done, late: v.late, pending: v.pending }])
    ),
    captured_by: capturedBy || null,
    captured_at: new Date().toISOString(),
  }));
  for (let i = 0; i < payload.length; i += 500) {
    const { error } = await supabase
      .from("mis_period_snapshots")
      .upsert(payload.slice(i, i + 500), { onConflict: "employee_id,period_type,date_start" });
    if (error) throw error;
  }
};

/** Distinct saved periods of a type, newest first: [{ from, to }]. */
export const fetchSnapshotPeriods = async (periodType) => {
  const { data, error } = await supabase
    .from("mis_period_snapshots")
    .select("date_start, date_end")
    .eq("period_type", periodType)
    .order("date_start", { ascending: false })
    .limit(5000);
  if (error) {
    if (isMissingTable(error)) return { periods: [], missing: true };
    throw error;
  }
  const seen = new Map();
  for (const r of data || []) if (!seen.has(r.date_start)) seen.set(r.date_start, { from: r.date_start, to: r.date_end });
  return { periods: [...seen.values()], missing: false };
};

export const fetchSnapshotRows = async (periodType, dateStart) => {
  const { data, error } = await supabase
    .from("mis_period_snapshots")
    .select("*")
    .eq("period_type", periodType)
    .eq("date_start", dateStart)
    .order("employee_name", { ascending: true });
  if (error) throw error;
  return data || [];
};

export const fetchAllSnapshots = async () => {
  const { data, error } = await supabase
    .from("mis_period_snapshots")
    .select("*")
    .order("date_start", { ascending: false })
    .limit(5000);
  if (error) {
    if (isMissingTable(error)) return { rows: [], missing: true };
    throw error;
  }
  return { rows: data || [], missing: false };
};

// ─── Settings ───────────────────────────────────────────────────────────────

export const fetchMisSettings = async () => {
  const { data, error } = await supabase.from("mis_settings").select("*").eq("id", 1).maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data || { id: 1, auto_submit_enabled: false, auto_submit_period: "WEEKLY" };
};

export const saveMisSettings = async (patch, userId) => {
  const { error } = await supabase
    .from("mis_settings")
    .upsert({ id: 1, ...patch, updated_by: userId || null, updated_at: new Date().toISOString() }, { onConflict: "id" });
  if (error) throw error;
};

// ─── Sheet history (old MIS score sheet, table from migration_mis_sheet_history.sql) ──────────

/** Distinct weeks of the imported sheet, newest first: [{ from, to }]. */
export const fetchSheetHistoryPeriods = async () => {
  const { data, error } = await supabase
    .from("mis_sheet_history")
    .select("date_start, date_end")
    .order("date_start", { ascending: false })
    .limit(5000);
  if (error) {
    if (isMissingTable(error)) return { periods: [], missing: true };
    throw error;
  }
  const seen = new Map();
  for (const r of data || []) if (!seen.has(r.date_start)) seen.set(r.date_start, { from: r.date_start, to: r.date_end });
  return { periods: [...seen.values()], missing: false };
};

/** One week of the imported sheet; onlyEmployeeId limits it to a single person (non-admin view). */
export const fetchSheetHistoryRows = async (dateStart, onlyEmployeeId = null) => {
  let q = supabase.from("mis_sheet_history").select("*").eq("date_start", dateStart).order("person_name", { ascending: true });
  if (onlyEmployeeId) q = q.eq("employee_id", onlyEmployeeId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
};

/** All imported rows whose week starts between two dates (inclusive); used for monthly / yearly roll-ups. */
export const fetchSheetHistoryRange = async (fromDate, toDate, onlyEmployeeId = null) => {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("mis_sheet_history").select("*").gte("date_start", fromDate).lte("date_start", toDate).order("date_start", { ascending: true }).range(from, from + 999);
    if (onlyEmployeeId) q = q.eq("employee_id", onlyEmployeeId);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
};
