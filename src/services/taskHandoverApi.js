// ============================================================================
// taskHandoverApi.js
// Permanent task handover / reassignment for inactive or offboarded employees.
// Moves all open tasks AND recurring templates (checklist, weekly calls, MIS,
// order MIS ownership) to another active user — without any auto-return.
// ============================================================================
import supabase from "../supabaseClient";
import { fetchTasksWithSubtasks } from "./schemaApi";
import { requestCountsRefresh } from "../utils/sidebarCounts";

export const HANDOVER_SOURCE_LABELS = {
  party: "Party Task",
  subtask: "Party Sub-task",
  delegation: "Delegation",
  checklist_template: "Checklist (Recurring)",
  checklist_occ: "Checklist (Occurrence)",
  weekly_call_template: "Weekly Call (Recurring)",
  weekly_call_occ: "Weekly Call (Occurrence)",
  mis_template: "MIS Task (Recurring)",
  mis_occ: "MIS (Occurrence)",
  order_mis: "Order MIS Owner",
  company_manager: "Company (Account Manager)",
};

const dayOf = (v) => (v ? String(v).slice(0, 10) : "");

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

/** Active users who can receive transferred tasks. */
export const fetchHandoverTargets = async () => {
  const { data, error } = await supabase
    .from("users")
    .select("id, name, username, role")
    .eq("is_active", true)
    .in("role", ["employee", "admin", "hod"])
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

/**
 * Fetches ALL open tasks and active recurring task assignments for `userId`
 * (no date window restriction) so they can be permanently handed over.
 */
export const fetchAllUserTasksForHandover = async ({ userId, userNames = [] }) => {
  const uid = Number(userId);
  const tasks = [];
  const warnings = [];
  const names = userNames
    .filter(Boolean)
    .map((n) => String(n).trim().toLowerCase());

  const safe = async (label, fn) => {
    try {
      await fn();
    } catch (e) {
      console.error(`handover tasks (${label})`, e);
      warnings.push(`${label}: ${e?.message || "could not load"}`);
    }
  };

  await Promise.all([
    /* 1. Party tasks + sub-tasks (all open, any due date) */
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
      );
      rows.forEach((r) => {
        const field =
          Number(r.assigned_member_1) === uid ? "assigned_member_1" : "assigned_member_2";
        tasks.push({
          key: `${r.is_subtask ? "subtask" : "party"}-${r.id}`,
          source: r.is_subtask ? "subtask" : "party",
          id: r.id,
          ref: r.task_no || `#${r.id}`,
          title: r.description_of_work || r.type_of_work || "Task",
          party: r.company?.company_name || r.company?.name || "—",
          system: r.systems?.name || null,
          dueDate: dayOf(r.expected_date_to_close),
          status: r.status,
          field,
          role: field === "assigned_member_1" ? "Member 1" : "Member 2",
          raw: r,
        });
      });
    }),

    /* 2. Delegated tasks (all non-completed) */
    safe("Delegation", async () => {
      const { data, error } = await supabase
        .from("delegated_tasks")
        .select("*")
        .eq("assigned_to", uid)
        .neq("status", "Completed");
      if (error) throw error;
      const rows = data || [];
      const sysMap = await lookupSystems(rows.map((r) => r.system_id));
      rows.forEach((r) => {
        const sys = r.system_id ? sysMap.get(Number(r.system_id)) : null;
        tasks.push({
          key: `delegation-${r.id}`,
          source: "delegation",
          id: r.id,
          ref: r.serial_number || `DLG #${r.id}`,
          title: r.task_details || "Delegated task",
          party: sys?.partyName || r.category || "Internal",
          system: sys?.systemName || null,
          dueDate: dayOf(r.new_target_date || r.target_date),
          status: r.status || "Pending",
          field: "assigned_to",
          raw: r,
        });
      });
    }),

    /* 3. Checklist recurring templates + standalone overridden open occurrences */
    safe("Checklist", async () => {
      const { data: tpls, error: tplErr } = await supabase
        .from("checklist_tasks")
        .select("*")
        .eq("assigned_to", uid)
        .neq("is_active", false);
      if (tplErr) throw tplErr;

      const tplRows = tpls || [];
      const tplIds = new Set(tplRows.map((t) => Number(t.id)));
      const sysMap = await lookupSystems(tplRows.map((t) => t.system_id));

      tplRows.forEach((t) => {
        const sys = t.system_id ? sysMap.get(Number(t.system_id)) : null;
        tasks.push({
          key: `checklist_template-${t.id}`,
          source: "checklist_template",
          id: t.id,
          ref: `CL #${t.id}`,
          title: t.task_name || t.description || "Checklist task",
          party: sys?.partyName || t.task_type || "Internal",
          system: sys?.systemName || null,
          dueDate: t.frequency || "Recurring",
          status: "Active Template",
          field: "assigned_to",
          raw: t,
        });
      });

      const { data: occs, error: occErr } = await supabase
        .from("checklist_occurrences")
        .select("*, checklist:checklist_tasks!checklist_task_id(*)")
        .eq("assigned_to", uid)
        .neq("status", "Completed");
      if (!occErr && Array.isArray(occs)) {
        const extraOccs = occs.filter((o) => !tplIds.has(Number(o.checklist_task_id)));
        const extraSys = await lookupSystems(extraOccs.map((o) => o.checklist?.system_id));
        extraOccs.forEach((o) => {
          const tpl = o.checklist || {};
          const sys = tpl.system_id ? extraSys.get(Number(tpl.system_id)) : null;
          tasks.push({
            key: `checklist_occ-${o.id}`,
            source: "checklist_occ",
            id: o.id,
            ref: `CL-OCC #${o.id}`,
            title: tpl.task_name || tpl.description || "Checklist occurrence",
            party: sys?.partyName || tpl.task_type || "Internal",
            system: sys?.systemName || null,
            dueDate: dayOf(o.due_date),
            status: o.status || "Pending",
            field: "assigned_to",
            raw: o,
          });
        });
      }
    }),

    /* 4. Weekly calls recurring templates + standalone overridden open occurrences */
    safe("Weekly calls", async () => {
      const { data: wcs, error: wcErr } = await supabase
        .from("weekly_calls")
        .select("*")
        .neq("is_active", false);
      if (wcErr) throw wcErr;

      const myWcs = (wcs || []).filter((w) => {
        if (w.calling_person_id != null) return Number(w.calling_person_id) === uid;
        return names.includes(String(w.calling_person_name || "").trim().toLowerCase());
      });
      const wcIds = new Set(myWcs.map((w) => Number(w.id)));

      myWcs.forEach((w) => {
        tasks.push({
          key: `weekly_call_template-${w.id}`,
          source: "weekly_call_template",
          id: w.id,
          ref: `WC #${w.id}`,
          title: w.task_description || `Call ${w.responsible_person || ""}`.trim() || "Weekly Call",
          party: w.party_name || "—",
          system: null,
          dueDate: w.day_name || "Weekly",
          status: "Active Template",
          field: "calling_person_id",
          raw: w,
        });
      });

      const { data: occs, error: occErr } = await supabase
        .from("weekly_call_occurrences")
        .select("*, weekly_call:weekly_calls!weekly_call_id(*)")
        .eq("calling_person_id", uid)
        .neq("status", "Completed");
      if (!occErr && Array.isArray(occs)) {
        occs
          .filter((o) => !wcIds.has(Number(o.weekly_call_id)))
          .forEach((o) => {
            const tpl = o.weekly_call || {};
            tasks.push({
              key: `weekly_call_occ-${o.id}`,
              source: "weekly_call_occ",
              id: o.id,
              ref: `WC-OCC #${o.id}`,
              title: tpl.task_description || `Call ${tpl.responsible_person || ""}`.trim() || "Weekly Call",
              party: tpl.party_name || "—",
              system: null,
              dueDate: dayOf(o.due_date),
              status: o.status || "Pending",
              field: "calling_person_id",
              raw: o,
            });
          });
      }
    }),

    /* 5. Orders MIS ownership + MIS tasks + standalone open occurrences */
    safe("MIS & Orders", async () => {
      const { data: ords, error: ordErr } = await supabase
        .from("orders")
        .select("id, serial_number, party_name, mis_id, is_active")
        .eq("mis_id", uid)
        .neq("is_active", false);
      if (!ordErr && Array.isArray(ords)) {
        ords.forEach((o) => {
          tasks.push({
            key: `order_mis-${o.id}`,
            source: "order_mis",
            id: o.id,
            ref: o.serial_number || `ORD #${o.id}`,
            title: `MIS Owner — ${o.party_name || "Order"}`,
            party: o.party_name || "—",
            system: null,
            dueDate: "All Order MIS",
            status: "Active Order",
            field: "mis_id",
            raw: o,
          });
        });
      }

      const { data: misTpls, error: misErr } = await supabase
        .from("mis_tasks")
        .select("*")
        .eq("assigned_user_id", uid)
        .neq("is_active", false);
      if (misErr) throw misErr;

      const misRows = misTpls || [];
      const misIds = new Set(misRows.map((m) => Number(m.id)));
      const orderIds = [...new Set(misRows.map((m) => m.order_id).filter(Boolean))];
      const { data: relOrds } = orderIds.length
        ? await supabase.from("orders").select("id, serial_number, party_name").in("id", orderIds)
        : { data: [] };
      const ordMap = new Map((relOrds || []).map((o) => [Number(o.id), o]));

      misRows.forEach((m) => {
        const ord = ordMap.get(Number(m.order_id)) || null;
        tasks.push({
          key: `mis_template-${m.id}`,
          source: "mis_template",
          id: m.id,
          ref: ord?.serial_number || `MIS #${m.id}`,
          title: m.task_name || m.description || "MIS task",
          party: ord?.party_name || "—",
          system: null,
          dueDate: m.day_name || "Recurring",
          status: m.status || "Active Template",
          field: "assigned_user_id",
          raw: m,
        });
      });

      // Open MIS rows this person does, or owns (a general MIS task has one row
      // per person; owner_user_id = whose companies it covers).
      let { data: occs, error: occErr } = await supabase
        .from("mis_task_occurrences")
        .select("*, mis_task:mis_tasks!mis_task_id(task_name)")
        .or(`assigned_user_id.eq.${uid},owner_user_id.eq.${uid}`)
        .neq("status", "Completed");
      if (occErr) {
        // before migration_mis_per_person_occurrences.sql there is no owner_user_id
        ({ data: occs, error: occErr } = await supabase
          .from("mis_task_occurrences")
          .select("*")
          .eq("assigned_user_id", uid)
          .neq("status", "Completed"));
      }
      if (!occErr && Array.isArray(occs)) {
        const companyIds = [...new Set(occs.map((o) => o.company_id).filter(Boolean))];
        const { data: comps } = companyIds.length
          ? await supabase.from("users").select("id, name, company_name").in("id", companyIds)
          : { data: [] };
        const compMap = new Map((comps || []).map((c) => [Number(c.id), c.company_name || c.name]));
        occs
          .filter((o) => !misIds.has(Number(o.mis_task_id)))
          .forEach((o) => {
            tasks.push({
              key: `mis_occ-${o.id}`,
              source: "mis_occ",
              id: o.id,
              ref: `MIS-OCC #${o.id}`,
              title: o.mis_task?.task_name || `MIS Occurrence #${o.mis_task_id || o.id}`,
              party: compMap.get(Number(o.company_id)) || "—",
              system: null,
              dueDate: dayOf(o.due_date),
              status: o.status || "Pending",
              field: "assigned_user_id",
              raw: o,
            });
          });
      }
    }),
  ]);

  // Companies this person is account manager of. Moving them is what moves
  // their general MIS tasks for good: the occurrence sync gives general MIS
  // tasks to whoever manages an active company.
  try {
    const { data: cos, error: coErr } = await supabase
      .from("users")
      .select("id, name, company_name, is_active")
      .eq("role", "company")
      .eq("account_manager_id", uid);
    if (coErr) throw coErr;
    (cos || []).forEach((c) => {
      tasks.push({
        key: `company_manager-${c.id}`,
        source: "company_manager",
        id: c.id,
        ref: `Company #${c.id}`,
        title: "Account manager of this company",
        party: c.company_name || c.name || "—",
        system: null,
        dueDate: "",
        status: c.is_active === false ? "Inactive company" : "Active",
        field: "account_manager_id",
        raw: c,
      });
    });
  } catch (e) {
    warnings.push(`Companies: ${e?.message || e}`);
  }

  return { tasks, warnings };
};

/**
 * Permanently transfers selected tasks/templates from `fromUserId` to `toUserId`.
 * Returns { done: task[], failed: [{ task, error }] }.
 */
export const transferHandoverTasks = async ({
  tasks,
  fromUserId,
  toUserId,
  toUserName = "",
}) => {
  const to = Number(toUserId);
  const from = Number(fromUserId);
  if (!to) throw new Error("Choose the active user to transfer tasks to.");
  if (to === from) throw new Error("Cannot transfer tasks to the same user.");

  const done = [];
  const failed = [];

  for (const t of tasks) {
    try {
      if (t.source === "party" || t.source === "subtask") {
        const tbl = t.source === "subtask" ? "task_subtasks" : "user_tasks";
        const other = t.field === "assigned_member_1" ? "assigned_member_2" : "assigned_member_1";
        let patch = { [t.field]: to };
        if (Number(t.raw?.[other]) === to) {
          patch =
            t.field === "assigned_member_1"
              ? { assigned_member_1: to, assigned_member_2: null }
              : { assigned_member_2: null };
        }
        const { data, error } = await supabase
          .from(tbl)
          .update(patch)
          .eq("id", t.id)
          .eq(t.field, from)
          .select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Task was already updated by someone else.");
      } else if (t.source === "delegation") {
        const { data, error } = await supabase
          .from("delegated_tasks")
          .update({ assigned_to: to })
          .eq("id", t.id)
          .eq("assigned_to", from)
          .select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Task was already updated by someone else.");
      } else if (t.source === "checklist_template") {
        const { error } = await supabase
          .from("checklist_tasks")
          .update({ assigned_to: to })
          .eq("id", t.id);
        if (error) throw error;
        await supabase
          .from("checklist_occurrences")
          .update({ assigned_to: to })
          .eq("checklist_task_id", t.id)
          .neq("status", "Completed");
      } else if (t.source === "checklist_occ") {
        const { error } = await supabase
          .from("checklist_occurrences")
          .update({ assigned_to: to })
          .eq("id", t.id);
        if (error) throw error;
      } else if (t.source === "weekly_call_template") {
        const patch = { calling_person_id: to };
        if (toUserName) patch.calling_person_name = toUserName;
        const { error } = await supabase
          .from("weekly_calls")
          .update(patch)
          .eq("id", t.id);
        if (error) throw error;
        await supabase
          .from("weekly_call_occurrences")
          .update({ calling_person_id: to })
          .eq("weekly_call_id", t.id)
          .neq("status", "Completed");
      } else if (t.source === "weekly_call_occ") {
        const { error } = await supabase
          .from("weekly_call_occurrences")
          .update({ calling_person_id: to })
          .eq("id", t.id);
        if (error) throw error;
      } else if (t.source === "mis_template") {
        const { error } = await supabase
          .from("mis_tasks")
          .update({ assigned_user_id: to })
          .eq("id", t.id);
        if (error) throw error;
        await supabase
          .from("mis_task_occurrences")
          .update({ assigned_user_id: to })
          .eq("mis_task_id", t.id)
          .neq("status", "Completed");
      } else if (t.source === "mis_occ") {
        // A permanent handover moves ownership too. When the new person already has
        // their own row for that task and date, ownership cannot move (one row per
        // person per date), so only the doer changes and the row stays "for" the
        // old owner. Rows they merely covered on someone's leave keep their owner.
        // A company-wise row's owner follows the company's account manager (the
        // database sync moves it), so here only the doer changes.
        const ownsIt =
          t.raw?.company_id == null &&
          t.raw?.owner_user_id != null &&
          Number(t.raw.owner_user_id) === from;
        let error = null;
        if (ownsIt) {
          ({ error } = await supabase
            .from("mis_task_occurrences")
            .update({ owner_user_id: to, assigned_user_id: to })
            .eq("id", t.id));
          if (error?.code === "23505") error = "conflict";
        }
        if (!ownsIt || error === "conflict") {
          ({ error } = await supabase
            .from("mis_task_occurrences")
            .update({ assigned_user_id: to })
            .eq("id", t.id));
        }
        if (error) throw error;
      } else if (t.source === "company_manager") {
        const { data, error } = await supabase
          .from("users")
          .update({ account_manager_id: to })
          .eq("id", t.id)
          .eq("account_manager_id", from)
          .select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error("Company was already moved by someone else.");
      } else if (t.source === "order_mis") {
        const { error } = await supabase
          .from("orders")
          .update({ mis_id: to })
          .eq("id", t.id);
        if (error) throw error;
        const { data: ordTasks } = await supabase
          .from("mis_tasks")
          .select("id")
          .eq("order_id", t.id)
          .eq("assigned_user_id", from);
        if (ordTasks?.length) {
          const ids = ordTasks.map((m) => m.id);
          await supabase
            .from("mis_tasks")
            .update({ assigned_user_id: to })
            .in("id", ids);
          await supabase
            .from("mis_task_occurrences")
            .update({ assigned_user_id: to })
            .in("mis_task_id", ids)
            .neq("status", "Completed");
        }
      }
      done.push(t);
    } catch (e) {
      failed.push({ task: t, error: e?.message || String(e) });
    }
  }

  if (done.length > 0) {
    try {
      requestCountsRefresh({});
    } catch {
      /* ignore */
    }
  }

  return { done, failed };
};
