import { isIgnoredName } from "@/lib/folders/select";

/** Enough to say "too many" without walking a whole disk. */
const MAX_ENTRIES = 5_000;

/** The folder being dropped, if there is one. Must run inside the drop event. */
export function droppedFolder(transfer: DataTransfer | null): FileSystemDirectoryEntry | "several" | null {
  const entries = [...(transfer?.items ?? [])].map((item) => item.webkitGetAsEntry?.() ?? null).filter((entry) => entry !== null);
  const folders = entries.filter((entry) => entry.isDirectory) as FileSystemDirectoryEntry[];
  if (folders.length === 0) return null;
  return folders.length === 1 && entries.length === 1 ? folders[0] : "several";
}

/** Every file inside, with the same paths a folder picker gives. */
export async function readFolder(root: FileSystemDirectoryEntry) {
  const found: Array<{ path: string; file: File }> = [];
  async function walk(folder: FileSystemDirectoryEntry, path: string): Promise<void> {
    const reader = folder.createReader();
    // Hands back about a hundred at a time, then an empty list.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (batch.length === 0) return;
      for (const entry of batch) {
        if (isIgnoredName(entry.name) || found.length >= MAX_ENTRIES) continue;
        const entryPath = `${path}/${entry.name}`;
        if (entry.isDirectory) await walk(entry as FileSystemDirectoryEntry, entryPath);
        else {
          const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
          found.push({ path: entryPath, file });
        }
      }
    }
  }
  await walk(root, root.name);
  return found;
}
