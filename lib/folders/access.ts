import { isUuid } from "@/lib/validation";
import { createClient } from "@/lib/supabase/server";

/** The signed-in user and one of their folders, or null. */
export async function openFolder(id: string) {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: folder } = await supabase.from("folders").select("id, name, status").eq("id", id).eq("user_id", user.id).maybeSingle();
  return folder ? { supabase, user, folder } : null;
}
