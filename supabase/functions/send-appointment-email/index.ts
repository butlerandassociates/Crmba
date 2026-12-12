import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireStaff } from "../_shared/auth.ts";

const SENDGRID_API_KEY = Deno.env.get("SENDGRID_API_KEY");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const INTAKE_FORM_BASE = "https://docs.google.com/forms/d/e/1FAIpQLSed6YY4dNn7yn_U7IakCfyTdQpNowwi48e1p3S9vgU7iKR7Rg/viewform";

function replaceVars(template: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce(
    (str, [key, val]) => str.replaceAll(`{${key}}`, val),
    template
  );
}

function buildHtml(body: string, intakeFormUrl: string, includeIntakeForm: boolean, timeVal?: string): string {
  // Split the body at the time line so the intake form button sits right below date/time
  let bodyTop = body;
  let bodyBottom: string | null = null;
  if (includeIntakeForm && timeVal) {
    const timeLinePattern = `Time: ${timeVal}`;
    const splitIdx = body.indexOf(timeLinePattern);
    if (splitIdx !== -1) {
      const afterTimeLine = splitIdx + timeLinePattern.length;
      const nextPara = body.indexOf("\n\n", afterTimeLine);
      if (nextPara !== -1) {
        bodyTop = body.slice(0, nextPara);
        bodyBottom = body.slice(nextPara).trimStart();
      }
    }
  }

  const intakeBlock = includeIntakeForm ? `
      <div style="border:1px solid #E8E4DC;border-radius:6px;padding:20px 24px;margin:24px 0;background:#FAFAF8;">
        <p style="font-family:Inter,sans-serif;font-size:9px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:#BB984D;margin:0 0 8px 0;">Before Your Appointment</p>
        <p style="font-family:Inter,sans-serif;font-size:13px;color:#3A3A38;line-height:1.6;margin:0 0 16px 0;">Please take a moment to complete our intake form — it helps us prepare and make the most of your time with us.</p>
        <div style="text-align:center;">
          <a href="${intakeFormUrl}" target="_blank" style="display:inline-block;background:#0A0A0A;color:#BB984D;font-family:Inter,sans-serif;font-size:12px;font-weight:500;letter-spacing:0.1em;text-transform:uppercase;text-decoration:none;padding:12px 24px;border-radius:4px;">Complete Intake Form →</a>
        </div>
      </div>` : "";

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap" rel="stylesheet" />
  <style>:root { color-scheme: light only; }</style>
</head>
<body style="margin:0;padding:0;background:#F5F3EF;font-family:Inter,sans-serif;color-scheme:light;">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px;">

    <!-- Header -->
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-radius:6px 6px 0 0;overflow:hidden;">
      <tr>
        <td bgcolor="#0A0A0A" style="background:#0A0A0A;border-radius:6px 6px 0 0;padding:28px 32px;text-align:center;">
          <img src="https://yohhdvwifjgarnaxrbev.supabase.co/storage/v1/object/public/assets/ba-logo.png" alt="" style="max-height:56px;width:auto;display:block;margin:0 auto 14px auto;border:0;outline:none;" />
          <p style="font-family:Inter,sans-serif;font-size:9px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:#BB984D;margin:0;">Butler &amp; Associates Construction, Inc.</p>
        </td>
      </tr>
    </table>

    <!-- Gold rule -->
    <div style="height:2px;background:linear-gradient(90deg,#BB984D,#8A7040);"></div>

    <!-- Body -->
    <div style="background:#fff;border:1px solid #E8E4DC;border-top:none;border-radius:0 0 6px 6px;padding:32px;">
      <p style="font-family:Inter,sans-serif;font-size:9px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:#BB984D;margin:0 0 10px 0;">
        Message from Butler &amp; Associates
      </p>
      <p style="font-family:Inter,sans-serif;font-size:14px;color:#3A3A38;line-height:1.7;margin:0 0 ${bodyBottom ? "0" : "28px"} 0;">${bodyTop.replace(/\n/g, '<br>')}</p>

      ${intakeBlock}

      ${bodyBottom ? `<p style="font-family:Inter,sans-serif;font-size:14px;color:#3A3A38;line-height:1.7;margin:0 0 28px 0;">${bodyBottom.replace(/\n/g, '<br>')}</p>` : ""}

      <p style="font-family:Inter,sans-serif;font-size:12px;color:#3A3A38;opacity:0.65;margin:0;line-height:1.6;">
        Questions? Reply to this email or reach us at
        <a href="tel:2566174691" style="color:#BB984D;text-decoration:none;">(256) 617-4691</a>.
      </p>
    </div>

    <!-- Footer -->
    <div style="text-align:center;padding:20px 0 0 0;">
      <p style="font-family:Inter,sans-serif;font-size:10px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:#BB984D;margin:0;">
        Butler &amp; Associates Construction, Inc.
      </p>
      <p style="font-family:Inter,sans-serif;font-size:11px;color:#3A3A38;opacity:0.55;margin:4px 0 0 0;">
        6275 University Drive NW, Suite 37-314 · Huntsville, AL 35806
      </p>
    </div>

  </div>
</body>
</html>`;
}

async function getAccessToken(refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id:     Deno.env.get("GOOGLE_CALENDAR_CLIENT_ID")!,
      client_secret: Deno.env.get("GOOGLE_CALENDAR_CLIENT_SECRET")!,
      grant_type:    "refresh_token",
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("Failed to refresh Google access token");
  return data.access_token;
}

type CalendarParams = {
  title: string;
  startDateTime: string;
  endDateTime: string;
  timeZone: string;
  location?: string;
  description?: string;
  attendeeEmail?: string;
  attendeeName?: string;
  ccEmails?: string[];
};

type CalendarResult = { id?: string; htmlLink?: string; hangoutLink?: string } | null;

function buildCalendarEventBody(params: CalendarParams) {
  const attendees: { email: string; displayName?: string }[] = [];
  if (params.attendeeEmail) attendees.push({ email: params.attendeeEmail, displayName: params.attendeeName });
  (params.ccEmails ?? []).forEach((email) => attendees.push({ email }));
  return {
    summary:  params.title,
    location: params.location,
    description: params.description,
    start: { dateTime: params.startDateTime, timeZone: params.timeZone },
    end:   { dateTime: params.endDateTime,   timeZone: params.timeZone },
    attendees,
    reminders: {
      useDefault: false,
      overrides: [
        { method: "email", minutes: 24 * 60 },
        { method: "popup", minutes: 60 },
      ],
    },
    guestsCanSeeOtherGuests: true,
  };
}

async function createCalendarEvent(
  supabaseClient: ReturnType<typeof createClient>,
  params: CalendarParams
): Promise<CalendarResult> {
  try {
    const { data: settings } = await supabaseClient
      .from("company_settings")
      .select("google_calendar_refresh_token")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!settings?.google_calendar_refresh_token) return null;

    const accessToken = await getAccessToken(settings.google_calendar_refresh_token);

    const res = await fetch(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(buildCalendarEventBody(params)),
      }
    );

    if (!res.ok) return null;
    const event = await res.json();
    return { id: event.id, htmlLink: event.htmlLink, hangoutLink: event.hangoutLink };
  } catch {
    return null;
  }
}

async function deleteCalendarEvent(
  supabaseClient: ReturnType<typeof createClient>,
  eventId: string
): Promise<void> {
  try {
    const { data: settings } = await supabaseClient
      .from("company_settings")
      .select("google_calendar_refresh_token")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!settings?.google_calendar_refresh_token) return;
    const accessToken = await getAccessToken(settings.google_calendar_refresh_token);
    await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
      { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } }
    );
  } catch { /* ignore — old event may already be gone */ }
}

async function patchCalendarEvent(
  supabaseClient: ReturnType<typeof createClient>,
  eventId: string,
  params: CalendarParams
): Promise<CalendarResult> {
  try {
    const { data: settings } = await supabaseClient
      .from("company_settings")
      .select("google_calendar_refresh_token")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!settings?.google_calendar_refresh_token) return null;

    const accessToken = await getAccessToken(settings.google_calendar_refresh_token);

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(buildCalendarEventBody(params)),
      }
    );

    if (!res.ok) return null;
    const event = await res.json();
    return { id: event.id, htmlLink: event.htmlLink, hangoutLink: event.hangoutLink };
  } catch {
    return null;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  // staff (or another function / cron with the service key) only: see _shared/auth.ts
  const caller = await requireStaff(req, corsHeaders);
  if (caller instanceof Response) return caller;


  try {
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const {
      appointment_type_id,
      client_id,
      client_name,
      client_email,
      client_address,
      date,
      time,
      // Calendar params (optional — if provided, calendar event is created/updated server-side)
      title,
      start_datetime,
      end_datetime,
      time_zone,
      cc_emails,
      existing_google_event_id,
      is_reschedule,
    } = await req.json();

    console.log(`[send-appointment-email] client_id=${client_id} client=${client_name} email=${client_email} reschedule=${is_reschedule} existing_event=${existing_google_event_id ?? "none"}`);

    if (!client_email) {
      return new Response(JSON.stringify({ error: "client_email is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Create or update Google Calendar event
    let calendarEvent: CalendarResult = null;
    if (start_datetime && end_datetime && time_zone) {
      const calendarParams: CalendarParams = {
        title:         title ?? `Appointment – ${client_name ?? "Client"}`,
        startDateTime: start_datetime,
        endDateTime:   end_datetime,
        timeZone:      time_zone,
        location:      client_address ?? undefined,
        description:   `Appointment with ${client_name ?? "client"}`,
        attendeeEmail: client_email,
        attendeeName:  client_name ?? undefined,
        ccEmails:      cc_emails ?? [],
      };
      if (existing_google_event_id) {
        // Try to patch (move) the existing event — sends "Updated" to all attendees
        calendarEvent = await patchCalendarEvent(supabaseClient, existing_google_event_id, calendarParams);
        if (!calendarEvent) {
          console.log(`[send-appointment-email] PATCH failed for event=${existing_google_event_id} — falling back to delete+create`);
          await deleteCalendarEvent(supabaseClient, existing_google_event_id);
          calendarEvent = await createCalendarEvent(supabaseClient, calendarParams);
        } else {
          console.log(`[send-appointment-email] Calendar PATCHED event=${calendarEvent?.id}`);
        }
      } else {
        calendarEvent = await createCalendarEvent(supabaseClient, calendarParams);
        console.log(`[send-appointment-email] Calendar CREATED event=${calendarEvent?.id}`);
      }
    }

    const meetLink = calendarEvent?.hangoutLink ?? "";

    // Fetch appointment type template
    const { data: apptType } = await supabaseClient
      .from("appointment_types")
      .select("name, email_subject, email_body")
      .eq("id", appointment_type_id)
      .single();

    const typeName = apptType?.name ?? "Appointment";

    // Show intake form only for Initial Appointment type AND client hasn't completed it yet
    const isInitialType = typeName.toLowerCase().includes("initial");
    let intakeFormCompleted = false;
    if (isInitialType && client_id) {
      const { data: clientData } = await supabaseClient
        .from("clients")
        .select("intake_form_completed")
        .eq("id", client_id)
        .maybeSingle();
      intakeFormCompleted = clientData?.intake_form_completed ?? false;
    }
    const includeIntakeForm = isInitialType && !intakeFormCompleted;

    const intakeFormUrl = `https://client.butlerconstruction.co/intake/${encodeURIComponent(client_id ?? "")}`;

    const vars: Record<string, string> = {
      client_name:     client_name ?? "Valued Client",
      date:            date ?? "",
      time:            time ?? "",
      type:            typeName,
      address:         client_address ?? "",
      intake_form_url: intakeFormUrl,
      meet_link:       meetLink,
    };

    const rawBody =
      apptType?.email_body?.trim() ||
      `Your {type} has been confirmed.\n\nDate: {date}\nTime: {time}\nLocation: {address}\n\nWe look forward to meeting with you!`;

    const bodyText = replaceVars(rawBody, vars);
    const html = buildHtml(bodyText, intakeFormUrl, includeIntakeForm && !is_reschedule, time ?? "");
    const resolvedSubject = is_reschedule
      ? replaceVars("Your {type} has been rescheduled — Butler & Associates", vars)
      : replaceVars(apptType?.email_subject?.trim() || "Your {type} is Confirmed — Butler & Associates", vars);

    const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${SENDGRID_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: client_email, name: client_name }] }],
        from: {
          email: "noreply@butlerconstruction.co",
          name: "Butler & Associates Construction",
        },
        subject: resolvedSubject,
        content: [{ type: "text/html", value: html }],
        // Disable SendGrid click tracking — keeps links raw (the broken branded-link
        // domain url####.butlerconstruction.co was breaking the intake form link).
        // Matches every other send-* function which already sets this.
        tracking_settings: { click_tracking: { enable: false, enable_text: false } },
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      console.log(`[send-appointment-email] Email FAILED client_id=${client_id}: ${error}`);
      return new Response(JSON.stringify({ error }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[send-appointment-email] Email SENT to=${client_email} client_id=${client_id} calendar_event=${calendarEvent?.id ?? "none"}`);
    return new Response(
      JSON.stringify({
        success: true,
        calendar_event_id:  calendarEvent?.id ?? null,
        google_meet_link:   calendarEvent?.hangoutLink ?? null,
        calendar_html_link: calendarEvent?.htmlLink ?? null,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.log(`[send-appointment-email] EXCEPTION: ${err.message}`);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
