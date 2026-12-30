import { useSyncExternalStore } from "react";

/**
 * Sends a folder's files. Lives outside any component, so it carries on while
 * its owner moves between pages.
 */
export type FolderUpload = {
  folderId: string;
  total: number;
  sent: number;
  failed: Array<{ path: string; error: string }>;
  isDone: boolean;
};

const AT_ONCE = 3;
const WAIT_MS = 8_000;
const MAX_WAITS = 20;

let current: FolderUpload | null = null;
const listeners = new Set<() => void>();

function set(next: FolderUpload) {
  current = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useFolderUpload(): FolderUpload | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

export const isUploadingFolder = () => current !== null && !current.isDone;

const pause = () => new Promise((resolve) => setTimeout(resolve, WAIT_MS));

async function send(folderId: string, path: string, file: File): Promise<string | null> {
  for (let waits = 0; ; waits += 1) {
    const body = new FormData();
    body.append("file", file, file.name);
    body.append("path", path);
    const response = await fetch(`/api/folders/${folderId}/files`, { method: "POST", body }).catch(() => null);
    if (response?.ok) return null;
    // Over the limit for this minute, or offline for a moment: worth waiting for.
    if ((response === null && waits < 3) || (response?.status === 429 && waits < MAX_WAITS)) {
      await pause();
      continue;
    }
    const result = await response?.json().catch(() => null);
    return result?.error ?? "Could not be sent.";
  }
}

export async function finishFolder(folderId: string): Promise<boolean> {
  const response = await fetch(`/api/folders/${folderId}/finish`, { method: "POST" }).catch(() => null);
  return response?.ok ?? false;
}

export async function uploadFolder(folderId: string, files: Array<{ path: string; file: File }>) {
  set({ folderId, total: files.length, sent: 0, failed: [], isDone: false });
  const warn = (event: BeforeUnloadEvent) => event.preventDefault();
  window.addEventListener("beforeunload", warn);

  const queue = [...files];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { path, file } = next;
        const error = await send(folderId, path, file);
        set({
          ...current!,
          sent: current!.sent + (error ? 0 : 1),
          failed: error ? [...current!.failed, { path, error }] : current!.failed,
        });
      }
    }),
  );
  if (!(await finishFolder(folderId))) {
    await pause();
    await finishFolder(folderId);
  }
  window.removeEventListener("beforeunload", warn);
  set({ ...current!, isDone: true });
}
