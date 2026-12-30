import { MAX_UPLOAD_BYTES } from "@/lib/validation";

export const MAX_FOLDER_FILES = 500;

/** Never worth walking into: hidden folders, and other people's packages. */
export const isIgnoredName = (name: string) => name.startsWith(".") || name === "node_modules" || name === "__MACOSX";

export type FolderSelection<T> = {
  name: string;
  files: Array<{ path: string; file: T }>;
  bytes: number;
  skipped: { unsupported: number; tooLarge: number; empty: number };
};

/**
 * What in a chosen folder Cortex can read. Paths arrive as `Folder/sub/file.md`;
 * the ones returned leave the folder's own name off.
 */
export function selectFolderFiles<T extends { size: number }>(entries: Array<{ path: string; file: T }>): FolderSelection<T> {
  const selection: FolderSelection<T> = {
    name: (entries[0]?.path.split("/")[0] ?? "").trim().slice(0, 120) || "Folder",
    files: [],
    bytes: 0,
    skipped: { unsupported: 0, tooLarge: 0, empty: 0 },
  };
  for (const { path, file } of entries) {
    const parts = path.split("/").slice(1);
    // Not reported: nobody thinks of .DS_Store as a file they added.
    if (parts.length === 0 || parts.some(isIgnoredName)) continue;
    if (!/\.(pdf|md|txt)$/i.test(parts[parts.length - 1])) selection.skipped.unsupported += 1;
    else if (file.size === 0) selection.skipped.empty += 1;
    else if (file.size > MAX_UPLOAD_BYTES) selection.skipped.tooLarge += 1;
    else {
      selection.files.push({ path: parts.join("/"), file });
      selection.bytes += file.size;
    }
  }
  selection.files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  return selection;
}
