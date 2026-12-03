// Saves the "Updated remarks" of a PC row into the table that row actually comes from.
// (The old page sent Checklist / Weekly remarks to user_tasks by mistake.)

import supabase from "../../../supabaseClient";

export async function saveRemark(row, text) {
  const value = text && String(text).trim() ? String(text).trim() : null;
  const now = new Date().toISOString();
  let q;
  switch (row.source) {
    case "party":
      q = supabase.from("user_tasks").update({ remarks: value }).eq("id", row.id);
      break;
    case "delegation":
      q = supabase.from("delegated_tasks").update({ remarks: value }).eq("id", row.id);
      break;
    case "checklist":
      q = row.is_occurrence
        ? supabase.from("checklist_occurrences").update({ remarks: value, updated_at: now }).eq("id", row.id)
        : supabase.from("checklist_tasks").update({ remarks: value }).eq("id", row.id);
      break;
    case "weekly":
      q = row.is_occurrence
        ? supabase.from("weekly_call_occurrences").update({ remarks: value, updated_at: now }).eq("id", row.id)
        : supabase.from("weekly_calls").update({ customer_said: value }).eq("id", row.id);
      break;
    case "mis":
      q = supabase
        .from(row.is_occurrence ? "mis_task_occurrences" : "mis_tasks")
        .update({ remarks: value, updated_at: now })
        .eq("id", row.id);
      break;
    default:
      return value;
  }
  const { error } = await q;
  if (error) throw error;
  return value;
}
