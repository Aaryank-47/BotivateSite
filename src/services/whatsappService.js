// WhatsApp notification service (Meta Cloud API, template messages).
// Production: Browser -> Supabase Edge Function `whatsapp` (token in Supabase Secrets) -> graph.facebook.com
// Local dev:  Browser -> /api/whatsapp (Vite middleware in vite.config.js) unless VITE_USE_SUPABASE_WHATSAPP=true
//
// Senders NEVER throw; they return { ok, data?, error?, code? } so a WhatsApp
// failure can't break UI/DB flows. Wrap calls in `notify(...)` to fire-and-forget.

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const USE_LOCAL_API = import.meta.env.DEV && import.meta.env.VITE_USE_SUPABASE_WHATSAPP !== "true";
const ENDPOINT = USE_LOCAL_API ? "/api/whatsapp" : `${SUPABASE_URL}/functions/v1/whatsapp`;

/** Converts local formats to E.164 digits (no '+'). Defaults to India (91). */
export const sanitizePhone = (raw) => {
  let d = String(raw ?? "").replace(/\D/g, ""); // strip spaces, dashes, +, ()
  if (d.startsWith("00")) d = d.slice(2); // 0091... -> 91...
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1); // 098... -> 98...
  if (d.length === 10) d = "91" + d; // local 10-digit -> add country code
  return /^\d{11,15}$/.test(d) ? d : null;
};

// Meta error codes -> readable reasons
const ERROR_HINTS = {
  190: "Access token expired/invalid - generate a new token",
  132000: "Template parameter count mismatch",
  132001: "Template name does not exist or is not approved for this language",
  132005: "Translated text too long",
  132012: "Template parameter format mismatch",
  131030: "Recipient not in allowed list (test mode)",
  131047: "24h window closed - template required",
  131026: "Recipient cannot receive WhatsApp messages",
};

export const LOGIN_URL = "https://www.botivate.in/login";
// The approved Meta templates must contain an extra trailing {{n}} variable for the login link
// before this can be turned on (otherwise Meta rejects with 132000). Set VITE_WHATSAPP_LOGIN_LINK=true then.
const WITH_LOGIN_LINK = import.meta.env.VITE_WHATSAPP_LOGIN_LINK === "true";

// Meta rejects newlines/tabs and empty params in template variables.
const txt = (v) => ({
  type: "text",
  text: String(v ?? "").replace(/[\n\t]+/g, " ").trim().slice(0, 1000) || "-",
});
const body = (...vals) => ({ type: "body", parameters: vals.map(txt) });

function fail(error, code, templateName) {
  console.warn(`[WhatsApp] ${templateName} failed (${code}): ${error}`);
  return { ok: false, error, code };
}

/** Core sender. */
export async function sendWhatsAppTemplateMessage(recipientPhone, templateName, components = [], languageCode = "en") {
  const to = sanitizePhone(recipientPhone);
  if (!to) return fail(`Invalid phone number: "${recipientPhone}"`, "INVALID_PHONE", templateName);
  if (!templateName) return fail("Template name missing", "NO_TEMPLATE", templateName);

  if (!USE_LOCAL_API && !SUPABASE_URL) {
    return fail("WhatsApp service URL is not configured", "NO_ENDPOINT", templateName);
  }

  try {
    const headers = { "Content-Type": "application/json" };
    if (!USE_LOCAL_API && SUPABASE_ANON_KEY) {
      headers.apikey = SUPABASE_ANON_KEY;
      headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
    }

    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify({ to, templateName, languageCode, components }),
    });
    const json = await res.json().catch(() => ({}));
    if (json.ok) return { ok: true, data: json.data };

    const err = json.data?.error;
    const code = err?.code ?? res.status;
    return fail(ERROR_HINTS[code] || err?.message || json.error || `HTTP ${res.status}`, code, templateName);
  } catch (e) {
    return fail(`Network error: ${e.message}`, "NETWORK", templateName);
  }
}

/** Run a send in the background; never blocks and never throws. */
export const notify = (promise) => {
  Promise.resolve(promise).catch((e) => console.warn("[WhatsApp] unexpected:", e));
};

// ---------------------------------------------------------------------------
// Active templates — variable order MUST match approved Meta template exactly.
// ---------------------------------------------------------------------------

// Order received -> client
// Template: "Dear {{1}}, ... Type of Work: {{2}} ... Payment Type: {{3}} ... Quotation No.: {{4}} ... Customer ID: {{5}} ... Password: {{6}}"
export const sendOrderReceivedNotification = ({ clientPhone, clientName, typeOfWork, paymentType, quotationNo, loginId, password }) =>
  sendWhatsAppTemplateMessage(clientPhone, "order_received_v1", [
    body(clientName, typeOfWork, paymentType, quotationNo, loginId, password),
  ]);

// Checklist task assigned -> doer
// Template: "Hello {{1}}, {{2}} has assigned ... Task: {{3}} ... Description: {{4}} ... Scheduled Days: {{5}} ... Time: {{6}}"
export const sendChecklistReminderNotification = ({ employeePhone, employeeName, assignedBy, taskName, details, days, dueTime }) =>
  sendWhatsAppTemplateMessage(employeePhone, "new_checklist_task", [
    body(employeeName, assignedBy, taskName, details, days, dueTime, ...(WITH_LOGIN_LINK ? [LOGIN_URL] : [])),
  ], "en_US");

// Delegation assigned -> doer
// Template: "Hello {{1}}, {{2}} has assigned a delegation ... Task: {{3}} ... Target Date: {{4}} ... Target Time: {{5}}"
export const sendTaskDelegationNotification = ({ delegatedToPhone, delegatedToName, delegatedByName, taskDetails, targetDate, targetTime }) =>
  sendWhatsAppTemplateMessage(delegatedToPhone, "new_delegation_assigned", [
    body(delegatedToName, delegatedByName, taskDetails, targetDate, targetTime, ...(WITH_LOGIN_LINK ? [LOGIN_URL] : [])),
  ], "en_US");
