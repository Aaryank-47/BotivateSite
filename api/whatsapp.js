// Local dev proxy for the WhatsApp Cloud API (`vite dev` -> /api/whatsapp).
// The access token lives ONLY here (process.env) and never reaches the browser.
// Production uses the Supabase Edge Function `supabase/functions/whatsapp/index.ts`.

export const sanitizePhone = (raw) => {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = "91" + d;
  return /^\d{11,15}$/.test(d) ? d : null;
};

// Meta rejects newlines/tabs and empty values in template variables.
export const templateBody = (...vals) => ({
  type: "body",
  parameters: vals.map((v) => ({
    type: "text",
    text: String(v ?? "").replace(/[\n\t]+/g, " ").trim().slice(0, 1000) || "-",
  })),
});

/** Returns { ok, status, data, error }. Never throws. */
export async function sendTemplate(to, templateName, languageCode = "en_US", components = []) {
  const { WHATSAPP_API_VERSION = "v21.0", WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN } = process.env;
  if (!WHATSAPP_PHONE_NUMBER_ID || !WHATSAPP_ACCESS_TOKEN) {
    return { ok: false, status: 500, data: null, error: "WhatsApp env vars are not configured on the server" };
  }

  // TESTING ONLY: route every send through an approved no-variable template (e.g. hello_world).
  if (process.env.WHATSAPP_TEST_TEMPLATE) {
    console.warn(`[WhatsApp] TEST MODE: "${templateName}" sent as "${process.env.WHATSAPP_TEST_TEMPLATE}"`);
    templateName = process.env.WHATSAPP_TEST_TEMPLATE;
    languageCode = process.env.WHATSAPP_TEST_LANGUAGE || "en_US";
    components = [];
  }
  const phone = sanitizePhone(to);
  if (!phone || !templateName) {
    return { ok: false, status: 400, data: null, error: !phone ? "Invalid phone number" : "templateName is required" };
  }

  try {
    const r = await fetch(
      `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: phone,
          type: "template",
          template: { name: templateName, language: { code: languageCode }, components },
        }),
      }
    );
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.ok ? 200 : r.status, data, error: r.ok ? null : data?.error?.message || `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, status: 502, data: null, error: `Upstream request failed: ${e.message}` };
  }
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "POST") {
    res.statusCode = 405;
    return res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
  }

  // Body may already be parsed (Vercel) or need manual reading (vite middleware).
  let body = req.body;
  if (!body || typeof body !== "object") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try { body = JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { body = {}; }
  }

  const { to, templateName, languageCode = "en_US", components = [] } = body;
  const r = await sendTemplate(to, templateName, languageCode, components);
  res.statusCode = r.ok ? 200 : r.status;
  return res.end(JSON.stringify(r.ok || r.data ? { ok: r.ok, data: r.data } : { ok: false, error: r.error }));
}
