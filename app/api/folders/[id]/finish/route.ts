import { after, NextResponse } from "next/server";
import { openFolder } from "@/lib/folders/access";
import { drainIngestionQueue } from "@/lib/ingestion/queue";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/** Everything has been sent: synthesise once it has all been read. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const opened = await openFolder((await params).id);
  if (!opened) return NextResponse.json({ error: "Folder not found." }, { status: 404 });

  // Only the worker's role may change a status. Ownership was checked above.
  const { error } = await createAdminClient()
    .from("folders")
    .update({ status: "waiting" })
    .eq("id", opened.folder.id)
    .eq("status", "adding");
  if (error) {
    console.error("Failed to finish folder", error);
    return NextResponse.json({ error: "Unable to finish." }, { status: 500 });
  }
  after(() => drainIngestionQueue(`folder:${opened.user.id}`).catch((reason) => console.error("Reading failed", reason)));
  return NextResponse.json({ ok: true });
}
