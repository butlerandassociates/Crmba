import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkWebhookSecret } from "../_shared/webhook-secret.ts";

/**
 * SendGrid Event Webhook — Bounce + Open Handler
 *
 * SendGrid calls this endpoint when an email bounces or is dropped.
 * We log the failure to the client's activity log so the team knows
 * which client emails are invalid.
 *
 * It also records "open" events for emails sent from the CRM with a tracking_id (custom arg), so the
 * Activity Log can show "Opened · <time> · N×" next to the email (Jonathan, Oct 19 2026).
 *
 * Setup in SendGrid:
 *   Mail Settings → Event Webhook → HTTP POST URL:
 *   https://yohhdvwifjgarnaxrbev.supabase.co/functions/v1/handle-sendgrid-bounce
 *   Enable: Bounces, Blocks, Dropped, Deferred (optional) and Opened
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Event types from SendGrid that indicate permanent delivery failure
// "deferred" is excluded — it means SendGrid is retrying and fires every 30-60min, flooding the log
const FAILURE_EVENTS = new Set(["bounce", "blocked", "dropped"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  const denied = checkWebhookSecret(req, "SENDGRID_WEBHOOK_SECRET", corsHeaders);
  if (denied) return denied;

  // SendGrid sends POST with JSON array of events
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const events = await req.json() as Array<{
      event:  string;
      email:  string;
      reason?: string;
      type?:  string;  // bounce type: "bounce" | "blocked"
      timestamp?: number;
      sg_event_id?: string;   // unique per event — lets record_email_open ignore SendGrid retries
      tracking_id?: string;   // the custom arg we attach in send-email
    }>;

    if (!Array.isArray(events)) {
      return new Response(JSON.stringify({ error: "Expected array of events" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[handle-sendgrid-bounce] received ${events.length} event(s) — ${events.filter((e) => FAILURE_EVENTS.has(e.event)).length} failure(s)`);

    // Opens of tracked emails
    const opens = events.filter((e) => e.event === "open" && e.sg_event_id && e.tracking_id && UUID_RE.test(e.tracking_id));
    let opensRecorded = 0;
    for (const evt of opens) {
      const openedAt = new Date((evt.timestamp ?? Math.floor(Date.now() / 1000)) * 1000).toISOString();
      const { data: isNew, error: openErr } = await supabase.rpc("record_email_open", {
        p_event_id: evt.sg_event_id,
        p_tracking_id: evt.tracking_id,
        p_opened_at: openedAt,
      });
      if (openErr) console.warn(`[handle-sendgrid-bounce] record_email_open failed: ${openErr.message}`);
      else if (isNew) opensRecorded++;
    }
    if (opens.length > 0) console.log(`[handle-sendgrid-bounce] opens: ${opensRecorded} new of ${opens.length}`);

    const failures = events.filter((e) => FAILURE_EVENTS.has(e.event));
    if (failures.length === 0) {
      return new Response(JSON.stringify({ skipped: true, reason: "no_failure_events", opens_recorded: opensRecorded }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: Array<{ email: string; logged: boolean; clientId?: string }> = [];

    for (const evt of failures) {
      const email = evt.email?.toLowerCase().trim();
      if (!email) continue;

      // Find client(s) with this email
      const { data: clients } = await supabase
        .from("clients")
        .select("id, first_name, last_name")
        .ilike("email", email);

      if (!clients || clients.length === 0) {
        results.push({ email, logged: false });
        continue;
      }

      const reason    = evt.reason ?? "No reason provided by mail server";
      const eventType = evt.event; // bounce / blocked / dropped / deferred

      const label: Record<string, string> = {
        bounce:  "Email hard bounced",
        blocked: "Email blocked by recipient server",
        dropped: "Email dropped",
      };
      const description = `${label[eventType] ?? "Email delivery failed"} for address ${email}: ${reason}`;

      for (const client of clients) {
        console.log(`[handle-sendgrid-bounce] ${evt.event} for email=${email} client_id=${client.id}`);
        await supabase.from("activity_log").insert({
          client_id:   client.id,
          action_type: "email_bounced",
          description,
          created_at:  new Date().toISOString(),
        });
        const clientName = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim();
        await supabase.from("notifications").insert({
          type:     "email_bounced",
          title:    "Email Bounced",
          message:  `${clientName} — email to ${email} failed to deliver. Update their contact info.`,
          link:     `/clients/${client.id}`,
          metadata: { client_id: client.id, client_name: clientName, email, event_type: eventType },
        });
        results.push({ email, logged: true, clientId: client.id });
      }
    }

    console.log(`[handle-sendgrid-bounce] SUCCESS: processed ${results.filter((r) => r.logged).length} of ${results.length} failure event(s)`);
    return new Response(JSON.stringify({ ok: true, processed: results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error(`[handle-sendgrid-bounce] FAILED: ${err.message}`);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
