"use server";

import { dashboardNav } from "@/lib/navigation";
import type { PaletteItem } from "@/lib/palette";
import { createClient } from "@/lib/supabase/server";

/** Everything the command bar can jump to. RLS scopes each read. */
export async function listPaletteItems(): Promise<PaletteItem[]> {
  const pages: PaletteItem[] = dashboardNav.map((item) => ({
    id: item.href,
    label: item.label,
    kind: "page",
    href: item.href,
  }));
  const supabase = await createClient();
  const [conversations, concepts, documents, folders] = await Promise.all([
    supabase.from("conversations").select("id, title").order("updated_at", { ascending: false }).limit(50),
    supabase.from("concepts").select("id, label").order("mention_count", { ascending: false }).limit(200),
    supabase.from("documents").select("id, title, folder_id").order("created_at", { ascending: false }).limit(200),
    supabase.from("folders").select("id, name").order("created_at", { ascending: false }).limit(50),
  ]);

  return [
    ...pages,
    ...(concepts.data ?? []).map((row): PaletteItem => ({
      id: row.id,
      label: row.label,
      kind: "idea",
      href: `/dashboard/search?q=${encodeURIComponent(row.label)}`,
    })),
    ...(conversations.data ?? []).map((row): PaletteItem => ({
      id: row.id,
      label: row.title,
      kind: "question",
      href: `/dashboard/ask?conversation=${row.id}`,
    })),
    ...(folders.data ?? []).map((row): PaletteItem => ({
      id: row.id,
      label: row.name,
      kind: "folder",
      href: `/dashboard/notes/${row.id}`,
    })),
    ...(documents.data ?? []).map((row): PaletteItem => ({
      id: row.id,
      label: row.title,
      kind: "document",
      href: `/dashboard/notes${row.folder_id ? `/${row.folder_id}` : ""}#${row.id}`,
    })),
  ];
}
