// Delete a user from Settings > Add User, only when nothing is linked to them.
// Most user foreign keys are "on delete set null" / "cascade", so the database
// will not block a delete by itself — these checks are what protect history.
import supabase from "../supabaseClient";

// [table, columns holding a user id, columns holding a user's name, select]
const REFERENCES = [
  ["user_tasks", ["assigned_member_1", "assigned_member_2", "assigned_by", "approved_by", "company_id", "completed_by"], ["posted_by", "taken_from", "completed_by_name"]],
  ["task_subtasks", ["assigned_member_1", "assigned_member_2", "assigned_by", "approved_by", "company_id", "completed_by"], ["posted_by", "made_by", "completed_by_name"], "*"],
  ["cmp_task", ["company_id", "posted_by", "taken_from", "assigned_by", "assigned_to"], ["posted_by", "taken_from"], "*"],
  ["delegated_tasks", ["assigned_by", "assigned_to", "completed_by"], ["completed_by_name"]],
  ["checklist_tasks", ["assigned_by", "assigned_to", "completed_by"], ["name", "completed_by_name"]],
  ["checklist_occurrences", ["assigned_to", "completed_by"], ["completed_by_name"]],
  ["weekly_calls", ["assigned_by", "assigned_to", "calling_person_id", "completed_by"], ["calling_person_name", "completed_by_name"]],
  ["weekly_call_occurrences", ["calling_person_id", "completed_by"], ["completed_by_name"]],
  ["mis_tasks", ["assigned_user_id", "created_by", "completed_by"], ["completed_by_name"]],
  ["mis_task_occurrences", ["assigned_user_id", "owner_user_id", "completed_by"], ["completed_by_name"]],
  ["mis_commitments", ["employee_id", "created_by"], [], "*"],
  ["mis_period_snapshots", ["employee_id", "captured_by"], []],
  ["mis_sheet_history", ["employee_id"], ["person_name"]],
  ["mis_settings", ["updated_by"], []],
  ["orders", ["mis_id", "account_manager_id", "company_id", "created_by"], [], "*"],
  ["task_testing", ["made_by", "tester_id", "assigned_by", "company_id"], ["tested_by", "db_checked_by", "approval_checked_by", "inform_checked_by"]],
  ["task_followups", ["followup_by", "followup_with"], ["followup_by_name"]],
  ["leave_applications", ["user_id", "approver_id", "approved_by"], []],
  ["leave_task_transfers", ["from_user_id", "to_user_id", "transferred_by"], []],
  ["systems", ["company_id"], [], "id, company_id"],
  ["system_requests", ["company_id", "requested_by", "decided_by"], []],
  ["team_members", ["user_id"], []],
  ["teams", ["hod_id"], []],
  ["users", ["account_manager_id"], []],
];

// The MIS dashboard saves a report row for every person, even one with no work.
// In these tables a row only counts when one of these numbers is above zero.
const WORK_COUNTS = {
  mis_period_snapshots: ["target", "actual_done", "late", "pending", "all_pending", "revised", "issues"],
  mis_sheet_history: ["target", "actual_done", "total_work_done", "week_pending", "all_pending"],
};

const PAGE = 1000;

const readAll = async (table, columns) => {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
};

const norm = (v) => String(v ?? "").trim().toLowerCase();

/**
 * Ids of the given users that are linked to any task or record.
 * Throws if any table cannot be read, so a failed check never allows a delete.
 */
export const fetchLinkedUserIds = async (users) => {
  const ids = new Set();
  const names = new Set();
  await Promise.all(
    REFERENCES.map(async ([table, idCols, nameCols, select]) => {
      const counts = WORK_COUNTS[table];
      const rows = await readAll(table, select || ["id", ...idCols, ...nameCols, ...(counts || [])].join(", "));
      rows.forEach((r) => {
        if (counts && !counts.some((c) => Number(r[c]) > 0)) return;
        idCols.forEach((c) => r[c] != null && ids.add(Number(r[c])));
        // some text columns store the person's name (or their id) instead of a FK
        nameCols.forEach((c) => r[c] != null && names.add(norm(r[c])));
      });
    })
  );
  return new Set(
    users
      .filter((u) => ids.has(Number(u.id)) || [u.name, u.username, u.id].some((v) => norm(v) && names.has(norm(v))))
      .map((u) => u.id)
  );
};

export const deleteUnlinkedUser = async (user) => {
  const linked = await fetchLinkedUserIds([user]);
  if (linked.has(user.id)) {
    throw new Error("This user now has linked tasks, so they cannot be deleted.");
  }
  const { data, error } = await supabase.from("users").delete().eq("id", user.id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("User was not deleted.");
};
