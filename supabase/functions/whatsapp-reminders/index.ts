// Supabase Edge Function: scheduled WhatsApp reminders at each task's own time (IST).
// Triggered every 5 minutes by pg_cron + pg_net (see supabase/setup_whatsapp_reminders.sql):
//   - Checklist: on each weekday in `days`, at `task_time` -> doer (new_checklist_task)
//   - Delegation: on `target_date`, at `target_time`, while Pending -> doer (new_delegation_assigned)
// Tasks without a time are sent at 11:00 IST.
//
// Pass JSON body {"force": true} to send everything due today up to now without moving saved state (testing).
// Required secrets: WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN
// Optional secrets: WHATSAPP_API_VERSION, WHATSAPP_CRON_SECRET, WHATSAPP_TEST_TEMPLATE, WHATSAPP_TEST_LANGUAGE
// Auto-injected by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

const DEFAULT_TIME = "11:00";
const TZ = "Asia/Kolkata";
const FIRST_RUN_LOOKBACK_MS = 5 * 60 * 1000;
const MAX_LOOKBACK_MS = 60 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const istDate = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD
const istWeekday = (date: string) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-US", { weekday: "short", timeZone: TZ }).toLowerCase();
const fmtDate = (date: string) => date.split("-").reverse().join("/");

const dueAt = (date: string, time: unknown) => {
  const m = String(time ?? "").trim().match(/^(\d{1,2}):(\d{2})/);
  const hhmm = m ? `${m[1].padStart(2, "0")}:${m[2]}` : DEFAULT_TIME;
  return Date.parse(`${date}T${hhmm}:00+05:30`);
};

const sanitizePhone = (raw: unknown): string | null => {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = "91" + d;
  return /^\d{11,15}$/.test(d) ? d : null;
};

const templateBody = (...vals: unknown[]) => ({
  type: "body",
  parameters: vals.map((v) => ({
    type: "text",
    text: String(v ?? "").replace(/[\n\t]+/g, " ").trim().slice(0, 1000) || "-",
  })),
});

// Needs the approved templates to have an extra trailing {{n}} variable; enable via secret WHATSAPP_LOGIN_LINK=true.
const LOGIN_LINK = Deno.env.get("WHATSAPP_LOGIN_LINK") === "true" ? ["https://www.botivate.in/login"] : [];

interface UserRow {
  id: number;
  name?: string;
  username?: string;
  phone?: string;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const cronSecret = Deno.env.get("WHATSAPP_CRON_SECRET") || "";
  if (cronSecret && req.headers.get("x-cron-secret") !== cronSecret) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }

  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const apiVersion = Deno.env.get("WHATSAPP_API_VERSION") || "v21.0";
  const testTemplate = Deno.env.get("WHATSAPP_TEST_TEMPLATE") || "";
  const testLanguage = Deno.env.get("WHATSAPP_TEST_LANGUAGE") || "";

  if (!supabaseUrl || !serviceKey || !phoneNumberId || !accessToken) {
    return json({ ok: false, error: "Missing Supabase or WhatsApp secrets" }, 500);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const force = body?.force === true;

  const sbHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  const sbGet = async (path: string) => {
    const r = await fetch(`${supabaseUrl}/rest/v1/${path}`, { headers: sbHeaders });
    if (!r.ok) throw new Error(`Supabase GET ${path} failed (${r.status}): ${await r.text()}`);
    return r.json();
  };

  const sendTemplate = async (to: unknown, templateName: string, components: unknown[]) => {
    const phone = sanitizePhone(to);
    if (!phone) return { ok: false, error: "Invalid phone number" };
    const name = testTemplate || templateName;
    const lang = testTemplate ? (testLanguage || "en_US") : "en_US";
    const comps = testTemplate ? [] : components;
    if (testTemplate) console.warn(`[WhatsApp] TEST MODE: "${templateName}" sent as "${testTemplate}"`);

    const r = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: phone,
        type: "template",
        template: { name, language: { code: lang }, components: comps },
      }),
    });
    const data = await r.json().catch(() => ({}));
    return {
      ok: r.ok,
      error: r.ok ? null : (data?.error?.message || `HTTP ${r.status}`),
    };
  };

  try {
    const endMs = Date.now();
    const stateRows = await sbGet("wa_reminder_state?id=eq.1&select=last_run_at");
    const lastMs = stateRows?.[0]?.last_run_at ? Date.parse(stateRows[0].last_run_at) : 0;
    const startMs = force
      ? Date.parse(`${istDate(endMs)}T00:00:00+05:30`)
      : Math.max(lastMs || (endMs - FIRST_RUN_LOOKBACK_MS), endMs - MAX_LOOKBACK_MS);

    const inWindow = (ts: number) => ts > startMs && ts <= endMs;
    const dates = [...new Set([istDate(startMs), istDate(endMs)])];

    const [allChecklists, delegationRows] = await Promise.all([
      sbGet("checklist_tasks?select=id,name,assigned_to,assigned_by,task_name,description,days,task_time,is_active"),
      sbGet(
        "delegated_tasks?select=id,assigned_to,assigned_by,task_details,target_date,target_time,status" +
          `&status=eq.Pending&target_date=in.(${dates.join(",")})`,
      ),
    ]);

    const checklists = [];
    for (const date of dates) {
      const weekday = istWeekday(date);
      for (const t of allChecklists) {
        if (t.is_active === false) continue;
        const onDay = (t.days || []).some((d: unknown) => String(d).trim().slice(0, 3).toLowerCase() === weekday);
        if (onDay && inWindow(dueAt(date, t.task_time))) checklists.push(t);
      }
    }
    const delegations = delegationRows.filter((t: { target_date: string; target_time: unknown }) =>
      inWindow(dueAt(t.target_date, t.target_time))
    );

    let sent = 0;
    let failed = 0;

    if (checklists.length || delegations.length) {
      const ids = new Set<number>();
      for (const t of [...checklists, ...delegations]) {
        if (t.assigned_to) ids.add(Number(t.assigned_to));
        if (t.assigned_by) ids.add(Number(t.assigned_by));
      }

      const users = new Map<number, UserRow>();
      if (ids.size) {
        for (const u of await sbGet(`users?select=id,name,username,phone&id=in.(${[...ids].join(",")})`)) {
          users.set(Number(u.id), u);
        }
      }

      const byName = new Map<string, UserRow>();
      if (checklists.some((t) => !t.assigned_to)) {
        for (const u of await sbGet("users?select=id,name,username,phone")) {
          byName.set(String(u.name || "").trim().toLowerCase(), u);
        }
      }

      const label = (u?: UserRow, fallback = "Admin") => u?.name || u?.username || fallback;
      const send = async (u: UserRow, what: string, template: string, components: unknown[]) => {
        if (!u?.phone) {
          console.log(`[reminders] skip ${what}: no phone for ${u?.name || "unknown user"}`);
          return;
        }
        const r = await sendTemplate(u.phone, template, components);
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
            t.task_time,
            ...LOGIN_LINK,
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
          templateBody(
            label(doer),
            label(users.get(Number(t.assigned_by))),
            t.task_details,
            fmtDate(t.target_date),
            t.target_time,
            ...LOGIN_LINK,
          ),
        ]);
      }
    }

    if (!force) {
      const save = await fetch(`${supabaseUrl}/rest/v1/wa_reminder_state?on_conflict=id`, {
        method: "POST",
        headers: { ...sbHeaders, Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({ id: 1, last_run_at: new Date(endMs).toISOString() }),
      });
      if (!save.ok) throw new Error(`Failed to save wa_reminder_state (${save.status}): ${await save.text()}`);
    }

    const summary = {
      ok: true,
      checklists: checklists.length,
      delegations: delegations.length,
      sent,
      failed,
    };
    console.log("[reminders]", summary);
    return json(summary);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[reminders] error:", msg);
    return json({ ok: false, error: msg }, 500);
  }
});
