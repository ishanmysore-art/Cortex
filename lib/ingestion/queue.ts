import { synthesizeWaitingFolders } from "@/lib/folders/worker";
import { processQueuedIngestionJobs } from "@/lib/ingestion/processor";

let running: Promise<void> | null = null;
let isAskedAgain = false;

/**
 * Reads everything queued, a few documents at a time, then synthesises any
 * folder that is complete.
 *
 * One pass runs at once in a process and later callers join it. A folder of
 * eighty files would otherwise start eighty passes and trip the provider's limits.
 */
export function drainIngestionQueue(workerName: string): Promise<void> {
  isAskedAgain = true;
  running ??= drain(workerName).finally(() => {
    running = null;
  });
  return running;
}

async function drain(workerName: string) {
  while (isAskedAgain) {
    isAskedAgain = false;
    while ((await processQueuedIngestionJobs(workerName, 4)).length > 0);
    await synthesizeWaitingFolders();
  }
}
