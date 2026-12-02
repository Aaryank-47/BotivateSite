// Node twin of supabase/functions/whatsapp-reminders/index.ts, used by `vite dev` (see vite.config.js).
// Sends WhatsApp reminders at each task's own scheduled time (IST):
//   - Checklist: on each weekday in `days`, at `task_time` -> doer (new_checklist_task)
//   - Delegation: on `target_date`, at `target_time`, while Pending -> doer (new_delegation_assigned)
// Tasks without a time are sent at 11:00. Keep this file and the Edge Function in sync.
import { sendTemplate, templateBody } from "./whatsapp.js";

const DEFAULT_TIME = "11:00";
const TZ = "Asia/Kolkata";

const istDate = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD
const istWeekday = (date) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-US", { weekday: "short", timeZone: TZ }).toLowerCase();
const fmtDate = (date) => date.split("-").reverse().join("/");

const dueAt = (date, time) => {
  const m = String(time ?? "").trim().match(/^(\d{1,2}):(\d{2})/);
  const hhmm = m ? `${m[1].padStart(2, "0")}:${m[2]}` : DEFAULT_TIME;
  return Date.parse(`${date}T${hhmm}:00+05:30`);
};

async function sbGet(path) {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase URL / anon key missing in .env");
  const r = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`Supabase GET ${path} failed (${r.status}): ${await r.text()}`);
  return r.json();
}

/** Sends every reminder due in (startMs, endMs]. Throws on Supabase errors so the caller can retry the window. */
export async function runReminders(startMs, endMs) {
  const inWindow = (ts) => ts > startMs && ts <= endMs;
  const dates = [...new Set([istDate(startMs), istDate(endMs)])];

  const [allChecklists, delegationRows] = await Promise.all([
    sbGet("checklist_tasks?select=id,name,assigned_to,assigned_by,task_name,description,days,task_time,is_active"),
    sbGet(
      "delegated_tasks?select=id,assigned_to,assigned_by,task_details,target_date,target_time,status" +
        `&status=eq.Pending&target_date=in.(${dates.join(",")})`
    ),
  ]);

  const checklists = [];
  for (const date of dates) {
    const weekday = istWeekday(date);
    for (const t of allChecklists) {
      if (t.is_active === false) continue;
      const onDay = (t.days || []).some((d) => String(d).trim().slice(0, 3).toLowerCase() === weekday);
      if (onDay && inWindow(dueAt(date, t.task_time))) checklists.push(t);
    }
  }
  const delegations = delegationRows.filter((t) => inWindow(dueAt(t.target_date, t.target_time)));
  if (!checklists.length && !delegations.length) return { checklists: 0, delegations: 0, sent: 0, failed: 0 };

  const ids = new Set();
  for (const t of [...checklists, ...delegations]) {
    if (t.assigned_to) ids.add(Number(t.assigned_to));
    if (t.assigned_by) ids.add(Number(t.assigned_by));
  }
  const users = new Map();
  if (ids.size) {
    for (const u of await sbGet(`users?select=id,name,username,phone&id=in.(${[...ids].join(",")})`)) users.set(Number(u.id), u);
  }
  const byName = new Map();
  if (checklists.some((t) => !t.assigned_to)) {
    for (const u of await sbGet("users?select=id,name,username,phone")) byName.set(String(u.name || "").trim().toLowerCase(), u);
  }

  const label = (u, fallback = "Admin") => u?.name || u?.username || fallback;
  let sent = 0;
  let failed = 0;
  const send = async (u, what, template, components) => {
    if (!u?.phone) {
      console.log(`[reminders] skip ${what}: no phone for ${u?.name || "unknown user"}`);
      return;
    }
    const r = await sendTemplate(u.phone, template, "en_US", components);
    if (r.ok) {
      sent++;
      console.log(`[reminders] sent ${what} -> ${u.name}`);
    } else {
      failed++;
      console.warn(`[reminders] FAILED ${what} -> ${u.name}: ${r.error}`);
    }
  };

  for (const t of checklists) {
    const doer = users.get(Number(t.assigned_to)) || byName.get(String(t.name || "").trim().toLowerCase());
    if (!doer) {
      console.log(`[reminders] skip checklist #${t.id}: doer "${t.name}" not found`);
      continue;
    }
    await send(doer, `checklist #${t.id}`, "new_checklist_task", [
      templateBody(
        label(doer),
        label(users.get(Number(t.assigned_by))),
        t.task_name,
        t.description,
        (t.days || []).join(", "),
        t.task_time
      ),
    ]);
  }

  for (const t of delegations) {
    const doer = users.get(Number(t.assigned_to));
    if (!doer) {
      console.log(`[reminders] skip delegation #${t.id}: doer not found`);
      continue;
    }
    await send(doer, `delegation #${t.id}`, "new_delegation_assigned", [
      templateBody(label(doer), label(users.get(Number(t.assigned_by))), t.task_details, fmtDate(t.target_date), t.target_time),
    ]);
  }

  return { checklists: checklists.length, delegations: delegations.length, sent, failed };
}
