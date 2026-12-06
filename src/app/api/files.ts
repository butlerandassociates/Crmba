/**
 * Files & Photos API
 * Upload, list, and delete client files from Supabase Storage.
 */

import { supabase, guessContentType } from "@/lib/supabase";

export const filesAPI = {
  /** All files attached to a client */
  getByClient: async (client_id: string) => {
    const { data, error } = await supabase
      .from("client_files")
      .select("*, uploader:profiles!client_files_user_id_fkey(first_name, last_name, role)")
      .eq("client_id", client_id)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data;
  },

  /** Upload a file to storage and record it in the DB */
  upload: async (client_id: string, file: File, file_type = "other", displayName?: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    const ext = file.name.split(".").pop();
    const path = `${client_id}/${Date.now()}.${ext}`;

    const bytes = await file.arrayBuffer();
    const { error: uploadError } = await supabase.storage
      .from("client-files")
      .upload(path, bytes, { contentType: guessContentType(file) });
    if (uploadError) throw new Error(uploadError.message);

    const { data: { publicUrl } } = supabase.storage
      .from("client-files")
      .getPublicUrl(path);

    const { data, error } = await supabase
      .from("client_files")
      .insert({
        client_id,
        user_id:        user?.id,
        file_name:      displayName?.trim() || file.name,
        file_url:       publicUrl,
        file_type,
        mime_type:      file.type,
        file_size_bytes: file.size,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  /** Rename a file, change its type, or tag a photo Before/After (the stored file itself is untouched) */
  update: async (id: string, patch: { file_name?: string; file_type?: string; photo_stage?: "before" | "after" | null }) => {
    const { data, error } = await supabase
      .from("client_files")
      .update(patch)
      .eq("id", id)
      .select("*, uploader:profiles!client_files_user_id_fkey(first_name, last_name, role)")
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  /** Remove from storage and delete DB record */
  delete: async (id: string, file_url: string) => {
    const path = file_url.split("/client-files/")[1];
    if (path) await supabase.storage.from("client-files").remove([path]);
    const { error } = await supabase.from("client_files").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { id };
  },
};

/** Alias used by client-detail page for photo uploads */
export const photosAPI = {
  upload: (clientId: string, file: File, file_type = "other", displayName?: string) => filesAPI.upload(clientId, file, file_type, displayName),
  getAll: (clientId: string)            => filesAPI.getByClient(clientId),
  delete: (id: string, url: string)     => filesAPI.delete(id, url),
};
