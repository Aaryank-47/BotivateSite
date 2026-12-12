// Follow-up history for Delegation / Checklist / Weekly tasks (table task_followups,
// see migration_task_followups.sql). One task -> many follow-ups, numbered 1, 2, 3 … per task.
// Writing a follow-up also copies its text into the task's own remarks column, so older
// pages that only read `remarks` keep showing the latest one.

import supabase from "../../../supabaseClient";
import { saveRemark } from "./remarksApi";

export const FOLLOWUP_SOURCES = new Set(["delegation", "checklist", "weekly"]);

export const FOLLOWUP_TYPES = [
  { key: "call", label: "Call" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "visit", label: "Visit" },
  { key: "remark", label: "Remark" },
];

export const FOLLOWUP_TYPE_LABEL = {
  call: "Call",
  whatsapp: "WhatsApp",
  visit: "Visit",
  remark: "Remark",
  extend: "Extended",
  imported: "Old remark",
};

export const supportsFollowups = (row) => !!row && FOLLOWUP_SOURCES.has(row.source);

/** The whole-task id a PC row belongs to (delegated_tasks / checklist_tasks / weekly_calls id). */
export function rootTaskId(row) {
  if (!row) return null;
  if (row.source === "checklist") return row.is_occurrence ? row._checklist_task_id ?? null : row.id;
  if (row.source === "weekly") return row.is_occurrence ? row._weekly_call_id ?? null : row.id;
  if (row.source === "delegation") return row.id;
  return null;
}

/** The day (occurrence) id of a recurring PC row, or null. */
export function occurrenceId(row) {
  return row && row.is_occurrence && (row.source === "checklist" || row.source === "weekly") ? row.id : null;
}

export const followupKey = (source, rootId) => (rootId == null ? null : `${source}:${rootId}`);
export const rowFollowupKey = (row) => followupKey(row?.source, rootTaskId(row));

/** True when the error means the migration has not been run yet. */
export const isMissingTable = (err) =>
  !!err && (err.code === "42P01" || err.code === "PGRST205" || (/task_followup/i.test(err.message || "") && /exist|schema cache/i.test(err.message || "")));

/**
 * Count + latest follow-up for every task that has one.
 * @returns {Promise<Map<string, object>>} key "source:rootTaskId"
 */
export async function fetchFollowupSummary() {
  const map = new Map();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("task_followup_summary")
      .select("*")
      .order("task_source", { ascending: true })
      .order("root_task_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    (data || []).forEach((s) => map.set(followupKey(s.task_source, s.root_task_id), s));
    if (!data || data.length < PAGE) break;
  }
  return map;
}

/**
 * Latest follow-up summary keyed by delegated_task_id (for DelegationTasks page).
 * Returns an empty Map if the task_followups migration has not been run yet.
 * @returns {Promise<Map<number, object>>}
 */
export async function fetchDelegationFollowupSummary() {
  const map = new Map();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("task_followup_summary")
      .select("root_task_id, last_remarks, last_followup_type, last_followup_at, last_followup_no, followup_count")
      .eq("task_source", "delegation")
      .order("root_task_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      if (isMissingTable(error)) return map;
      throw error;
    }
    (data || []).forEach((s) => {
      if (s.root_task_id != null) map.set(Number(s.root_task_id), s);
    });
    if (!data || data.length < PAGE) break;
  }
  return map;
}

const ROOT_COLUMN = { delegation: "delegated_task_id", checklist: "checklist_task_id", weekly: "weekly_call_id" };
const OCC_COLUMN = { checklist: "checklist_occurrence_id", weekly: "weekly_call_occurrence_id" };

/** Every follow-up of the task a PC row belongs to, newest first. */
export async function fetchFollowups(row) {
  const root = rootTaskId(row);
  const col = ROOT_COLUMN[row?.source];
  if (!col || root == null) return [];
  const { data, error } = await supabase
    .from("task_followups")
    .select("*")
    .eq(col, root)
    .order("followup_no", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  return data || [];
}

/**
 * Save a new follow-up for a PC row.
 * @param {object} row PC row (source delegation / checklist / weekly)
 * @param {{remarks: string, type?: string, nextDate?: string|null}} input
 * @param {{id?: number|null, name?: string|null}} by who is taking the follow-up
 */
export async function addFollowup(row, { remarks, type = "remark", nextDate = null }, by = {}) {
  const text = String(remarks || "").trim();
  if (!text) throw new Error("Write what was discussed.");
  const root = rootTaskId(row);
  if (!supportsFollowups(row) || root == null) throw new Error("Follow-ups are not available for this task.");

  const payload = {
    task_source: row.source,
    [ROOT_COLUMN[row.source]]: root,
    remarks: text,
    followup_type: type,
    task_status_at_followup: row.status || null,
    target_date_at_followup: row.planned_date || null,
    next_followup_date: nextDate || null,
    followup_by: by.id ?? null,
    followup_by_name: by.name || null,
    followup_with: row.person_id ?? null,
  };
  const occ = occurrenceId(row);
  if (occ != null) payload[OCC_COLUMN[row.source]] = occ;

  const { data, error } = await supabase.from("task_followups").insert(payload).select().single();
  if (error) throw error;

  // keep the task's own remarks column on the latest follow-up (older pages read it)
  try {
    await saveRemark(row, text);
  } catch (e) {
    console.warn("follow-up saved, but task remarks not updated:", e?.message || e);
  }
  return data;
}

/**
 * Log a delegation extension as a follow-up (fire-and-forget; never throws).
 * Used by the Delegation Tasks page after extendDelegatedTask succeeds.
 */
export async function logDelegationExtend(task, { newDate, newTime, reason }, by = {}) {
  try {
    const oldDate = task?.new_target_date || task?.target_date || task?.planned_date || null;
    const when = [newDate, newTime].filter(Boolean).join(" ");
    const { error } = await supabase.from("task_followups").insert({
      task_source: "delegation",
      delegated_task_id: task.id,
      remarks: `${String(reason || "").trim()}${oldDate ? ` (target ${String(oldDate).slice(0, 10)} → ${when})` : ` (new target ${when})`}`,
      followup_type: "extend",
      task_status_at_followup: "Extended",
      target_date_at_followup: newDate || null,
      followup_by: by.id ?? null,
      followup_by_name: by.name || null,
      followup_with: task.assigned_to ?? task.assignee?.id ?? null,
    });
    if (error && !isMissingTable(error)) console.warn("extend follow-up log:", error.message);
  } catch (e) {
    console.warn("extend follow-up log:", e?.message || e);
  }
}
