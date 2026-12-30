"use server";

import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation";

/**
 * Deletes one conversation, or all of them, with their messages and citations.
 *
 * What the user said about themselves is not touched: claims keep their own
 * record of the words, and are corrected or set aside on the model page.
 */
export async function deleteConversations(target: string | "all"): Promise<{ error?: string }> {
  if (target !== "all" && !isUuid(target)) return { error: "Invalid conversation." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const owned = supabase.from("conversations").delete().eq("user_id", user.id);
  const { error } = await (target === "all" ? owned : owned.eq("id", target));
  if (error) {
    console.error("Failed to delete conversations", error);
    return { error: "Unable to delete. Please try again." };
  }
  return {};
}
