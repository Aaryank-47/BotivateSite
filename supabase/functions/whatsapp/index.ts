// Supabase Edge Function: proxy for Meta WhatsApp Cloud API.
// Holds WHATSAPP_ACCESS_TOKEN in Supabase Secrets so it never reaches the browser.
// Required secrets: WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN
// Optional secrets: WHATSAPP_API_VERSION (default v21.0), WHATSAPP_TEST_TEMPLATE, WHATSAPP_TEST_LANGUAGE

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const sanitizePhone = (raw: unknown): string | null => {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = "91" + d;
  return /^\d{11,15}$/.test(d) ? d : null;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const apiVersion = Deno.env.get("WHATSAPP_API_VERSION") || "v21.0";
  const testTemplate = Deno.env.get("WHATSAPP_TEST_TEMPLATE") || "";
  const testLanguage = Deno.env.get("WHATSAPP_TEST_LANGUAGE") || "";

  if (!phoneNumberId || !accessToken) {
    return json({ ok: false, error: "WhatsApp secrets are not configured on Supabase" }, 500);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  let templateName = String(body.templateName ?? "");
  let languageCode = String(body.languageCode ?? "en_US");
  let components = Array.isArray(body.components) ? body.components : [];

  // TESTING ONLY: route every send through an approved no-variable template (e.g. hello_world).
  if (testTemplate) {
    console.warn(`[WhatsApp] TEST MODE: "${templateName}" sent as "${testTemplate}"`);
    templateName = testTemplate;
    languageCode = testLanguage || "en_US";
    components = [];
  }

  const phone = sanitizePhone(body.to);
  if (!phone || !templateName) {
    return json({ ok: false, error: !phone ? "Invalid phone number" : "templateName is required" }, 400);
  }

  try {
    const res = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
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
        template: {
          name: templateName,
          language: { code: languageCode },
          components,
        },
      }),
    });

    const data = await res.json().catch(() => ({}));
    return json({ ok: res.ok, data }, res.ok ? 200 : res.status);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json({ ok: false, error: `Upstream request failed: ${msg}` }, 502);
  }
});
