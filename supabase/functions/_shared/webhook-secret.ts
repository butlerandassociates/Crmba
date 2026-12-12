// Shared-secret check for inbound webhooks (Formspree, Angi, SendGrid, Google intake form).
// Enforced only once the named env secret is set, so deploying this changes nothing until the
// sender's URL carries ?secret=... (or an x-webhook-secret header) AND the secret is set — in that order.
export function checkWebhookSecret(req: Request, envName: string, headers: Record<string, string> = {}): Response | null {
  const expected = Deno.env.get(envName) ?? "";
  if (!expected) return null;
  const incoming = req.headers.get("x-webhook-secret") ?? new URL(req.url).searchParams.get("secret") ?? "";
  if (incoming.length === expected.length) {
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= incoming.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff === 0) return null;
  }
  console.warn(`[webhook-secret] rejected request: ${envName} mismatch`);
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
