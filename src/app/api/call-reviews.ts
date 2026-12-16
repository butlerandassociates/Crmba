import { supabase } from "@/lib/supabase";

export interface CallReview {
  id: string;
  caller_name: string | null;
  caller_phone: string;
  phone_digits: string;
  city: string | null;
  state: string | null;
  duration_seconds: number;
  recording_url: string | null;
  called_at: string;
  status: "pending" | "moved" | "dismissed";
  lead_source: { name: string } | null;
}

export const callReviewsAPI = {
  getAll: async (): Promise<CallReview[]> => {
    const { data, error } = await supabase
      .from("call_reviews")
      .select("id, caller_name, caller_phone, phone_digits, city, state, duration_seconds, recording_url, called_at, status, lead_source:lead_sources(name)")
      .in("status", ["pending", "dismissed"])
      .order("called_at", { ascending: false })
      .limit(1000);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as CallReview[];
  },

  /** Creates the client (with its call note) and returns its id. */
  moveToProspects: async (id: string): Promise<string> => {
    const { data, error } = await supabase.rpc("move_call_to_prospects", { p_id: id });
    if (error) throw new Error(error.message);
    return data as string;
  },

  setStatus: async (ids: string[], status: "pending" | "dismissed") => {
    const { data: { user } } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from("call_reviews")
      .update({ status, reviewed_by: status === "dismissed" ? user?.id ?? null : null, reviewed_at: status === "dismissed" ? new Date().toISOString() : null })
      .in("id", ids)
      .neq("status", "moved")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("This call was already handled by someone else.");
  },
};
