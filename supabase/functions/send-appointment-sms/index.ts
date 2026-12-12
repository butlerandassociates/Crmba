import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { requireStaff } from "../_shared/auth.ts";

const TWILIO_ACCOUNT_SID      = Deno.env.get("TWILIO_ACCOUNT_SID");
const TWILIO_AUTH_TOKEN       = Deno.env.get("TWILIO_AUTH_TOKEN");
const TWILIO_FROM_NUMBER      = Deno.env.get("TWILIO_PHONE_NUMBER");
const TWILIO_MESSAGING_SID    = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/** Normalize a phone number to E.164 (+1XXXXXXXXXX for US numbers). */
function toE164(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.startsWith("+")) return phone.replace(/[^\d+]/g, "");
  return null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  // staff (or another function / cron with the service key) only: see _shared/auth.ts
  const caller = await requireStaff(req, corsHeaders);
  if (caller instanceof Response) return caller;


  try {
    const {
      client_phone,
      client_first_name,
      date,
      time,
    } = await req.json();

    console.log(`[send-appointment-sms] phone=${client_phone} name=${client_first_name} date=${date} time=${time}`);

    if (!client_phone) {
      return new Response(JSON.stringify({ skipped: true, reason: "no_phone" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER) {
      return new Response(JSON.stringify({ error: "Twilio credentials not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const toNumber = toE164(client_phone);
    if (!toNumber) {
      return new Response(JSON.stringify({ error: `Invalid phone number: ${client_phone}` }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Twilio Lookup: validate line status before sending ──────────────────
    const credentials = btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`);
    const lookupUrl = `https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(toNumber)}?Fields=line_status`;
    const lookupRes = await fetch(lookupUrl, {
      headers: { "Authorization": `Basic ${credentials}` },
    });
    if (lookupRes.ok) {
      const lookupData = await lookupRes.json();
      const lineStatus = lookupData?.line_status?.status;
      // Block only definitively bad statuses — skip if unknown/null so we still attempt send
      if (lineStatus === "inactive" || lineStatus === "disconnected") {
        return new Response(
          JSON.stringify({ error: `Phone number appears to be ${lineStatus} — SMS not sent.`, line_status: lineStatus }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }
    // If Lookup itself fails (network, quota, etc.) we fall through and attempt the send anyway

    const firstName = (client_first_name ?? "").trim() || "there";
    const body = `Hi ${firstName},\n\nThis is confirmation from Butler & Associates Construction, Inc. for your upcoming appointment:\n\nDate & Time:\n${date} between ${time}\n\nJonathan Butler, our General Manager, will arrive within the scheduled time window. If you need to reschedule, please call us at 256-617-4691!`;

    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`;

    const params = new URLSearchParams();
    if (TWILIO_MESSAGING_SID) {
      params.set("MessagingServiceSid", TWILIO_MESSAGING_SID);
    } else {
      params.set("From", TWILIO_FROM_NUMBER!);
    }
    params.set("To", toNumber);
    params.set("Body", body);

    const response = await fetch(twilioUrl, {
      method: "POST",
      headers: {
        "Authorization": `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    const result = await response.json();

    if (!response.ok) {
      console.error(`[send-appointment-sms] FAILED: Twilio error code=${result.code} message=${result.message}`);
      return new Response(JSON.stringify({ error: result.message ?? "Twilio error", code: result.code }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[send-appointment-sms] SUCCESS: SMS sent to ${toNumber} sid=${result.sid}`);
    return new Response(JSON.stringify({ success: true, sid: result.sid }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error(`[send-appointment-sms] FAILED: ${err.message}`);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
