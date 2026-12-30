import { NextResponse } from "next/server";
import { storeUpload } from "@/lib/documents/upload";
import { openFolder } from "@/lib/folders/access";
import { MAX_FOLDER_FILES } from "@/lib/folders/select";
import { consumeRateLimit } from "@/lib/rate-limit";
import { validateUpload } from "@/lib/validation";

export const runtime = "nodejs";

/**
 * Adds one file to a folder.
 *
 * A route rather than a server action: actions run one at a time and are tied
 * to the page, and a folder should keep uploading while its owner looks around.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const opened = await openFolder((await params).id);
  if (!opened) return NextResponse.json({ error: "Folder not found." }, { status: 404 });
  const { supabase, user, folder } = opened;
  if (folder.status !== "adding") return NextResponse.json({ error: "This folder is no longer being added to." }, { status: 409 });

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  const path = formData?.get("path");
  if (!(file instanceof File) || typeof path !== "string") {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }
  const validated = validateUpload(file);
  if ("error" in validated) return NextResponse.json(validated, { status: 400 });

  const { count } = await supabase.from("documents").select("id", { count: "exact", head: true }).eq("folder_id", folder.id);
  if ((count ?? 0) >= MAX_FOLDER_FILES) return NextResponse.json({ error: "This folder is full." }, { status: 400 });
  if (!(await consumeRateLimit(supabase, "upload"))) {
    return NextResponse.json({ error: "Upload limit reached." }, { status: 429 });
  }

  // The place inside the folder tells two README.md files apart.
  const title = path.replace(/[\u0000-\u001f]/g, "").trim().slice(-255) || validated.title;
  const stored = await storeUpload(supabase, { userId: user.id, file, validated, title, folderId: folder.id });
  return NextResponse.json(stored, { status: "error" in stored ? 500 : 200 });
}
