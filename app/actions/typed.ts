"use server";

import { mapTyped } from "@/lib/concepts/typed";
import { createClient } from "@/lib/supabase/server";

/** Puts anything typed but not yet read onto the map. Does nothing when all is read. */
export async function mapWhatIsTyped() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) await mapTyped(supabase, user.id);
}
