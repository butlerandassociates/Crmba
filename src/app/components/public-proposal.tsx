import { useState, useEffect } from "react";
import { useRealtimeRefetch } from "../hooks/useRealtimeRefetch";
import { useParams } from "react-router";
import { supabase } from "@/lib/supabase";
import { Loader2 } from "lucide-react";
import { ProposalPage } from "./proposal-page/ProposalPage";

export function PublicProposal() {
  const { id } = useParams();
  const [proposal, setProposal] = useState<any>(null);
  const [client, setClient] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState<"accepted" | "declined" | null>(null);

  useEffect(() => {
    if (!id) return;
    // Anonymous clients can't read the tables directly — use the SECURITY DEFINER
    // RPC that returns just this one proposal (+ client + line items).
    supabase
      .rpc("get_public_proposal", { p_id: id })
      .then(({ data, error }) => {
        if (!error && data) {
          setProposal(data);
          setClient(data.client);
          if (data.status === "accepted") setDone("accepted");
          if (data.status === "declined") setDone("declined");
          // Mark as opened the first time a client views a sent proposal
          if (data.status === "sent") {
            supabase.rpc("mark_public_proposal_opened", { p_id: id }).then(() => {});
          }
        }
        setLoading(false);
      });
  }, [id]);

  useRealtimeRefetch(() => {
    if (!id) return;
    supabase
      .rpc("get_public_proposal", { p_id: id })
      .then(({ data }) => {
        if (data) {
          setProposal(data);
          setClient(data.client);
          if (data.status === "accepted") setDone("accepted");
          if (data.status === "declined") setDone("declined");
        }
      });
  }, ["estimates", "estimate_line_items"], `public-proposal-${id}`);

  const respond = async (action: "accept" | "decline", reason?: string) => {
    // All side effects (status, auto-void others, notification, activity log) run
    // atomically inside the SECURITY DEFINER RPC — anon has no direct table write.
    const { error } = await supabase.rpc("respond_to_public_proposal", {
      p_id: id, p_action: action, ...(action === "decline" ? { p_reason: reason || null } : {}),
    });
    if (error) return { ok: false, error: "We couldn't save that. Please try again or call us at (256) 617-4691." };
    setDone(action === "accept" ? "accepted" : "declined");
    return { ok: true };
  };

  if (loading) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: "#F5F3EF" }}>
        <Loader2 style={{ width: 24, height: 24, color: "#BB984D" }} className="animate-spin" />
      </div>
    );
  }

  if (!proposal) {
    return (
      <>
        <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300;400&family=Lato:wght@400;700&family=Inter:wght@400;500&display=swap" rel="stylesheet" />
        <div style={{ minHeight: "100vh", background: "#F5F3EF", fontFamily: "Inter, sans-serif" }}>
          <div style={{ background: "#0A0A0A" }}>
            <div style={{ maxWidth: 680, margin: "0 auto", padding: "28px 32px", textAlign: "center" }}>
              <img
                src="https://yohhdvwifjgarnaxrbev.supabase.co/storage/v1/object/public/assets/ba-logo.png"
                alt="Butler & Associates Construction"
                style={{ height: 56, width: "auto", display: "block", margin: "0 auto 14px auto" }}
                onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
              />
              <p style={{ color: "#BB984D", fontFamily: "Inter, sans-serif", fontSize: 9, fontWeight: 500, letterSpacing: "0.18em", textTransform: "uppercase", margin: 0 }}>
                Butler & Associates Construction, Inc.
              </p>
            </div>
          </div>
          <div style={{ height: 2, background: "linear-gradient(90deg, #BB984D, #8A7040)" }} />
          <div style={{ maxWidth: 680, margin: "0 auto", padding: "80px 32px", textAlign: "center" }}>
            <div style={{ width: 72, height: 72, borderRadius: "50%", background: "#fff", border: "1px solid #e8e4dc", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 24px auto" }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#BB984D" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                <polyline points="14 2 14 8 20 8"/>
                <line x1="9" y1="13" x2="15" y2="13"/>
                <line x1="9" y1="17" x2="11" y2="17"/>
              </svg>
            </div>
            <h2 style={{ fontFamily: "Cormorant Garamond, serif", fontSize: 30, fontWeight: 300, color: "#0A0A0A", margin: "0 0 10px 0" }}>Proposal Not Found</h2>
            <p style={{ fontFamily: "Inter, sans-serif", fontSize: 14, color: "#3A3A38", opacity: 0.65, lineHeight: 1.7, margin: "0 0 32px 0" }}>
              This proposal link may have expired or is no longer available.<br />Please contact us if you believe this is an error.
            </p>
            <div style={{ borderTop: "1px solid #e8e4dc", paddingTop: 24 }}>
              <p style={{ fontFamily: "Inter, sans-serif", fontSize: 13, color: "#3A3A38", opacity: 0.6, margin: "0 0 4px 0" }}>
                Questions? Reach us at{" "}
                <a href="mailto:info@butlerconstruction.co" style={{ color: "#BB984D", textDecoration: "none" }}>info@butlerconstruction.co</a>
                {" "}or{" "}
                <a href="tel:2566174691" style={{ color: "#BB984D", textDecoration: "none" }}>(256) 617-4691</a>
              </p>
              <p style={{ fontFamily: "Inter, sans-serif", fontSize: 11, color: "#3A3A38", opacity: 0.4, margin: "4px 0 0 0" }}>
                6275 University Drive NW, Suite 37-314 · Huntsville, AL 35806
              </p>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <ProposalPage
      data={{ ...proposal, client }}
      status={done}
      onAccept={() => respond("accept")}
      onDecline={(reason) => respond("decline", reason)}
    />
  );
}
