import type { ChildProcess } from "node:child_process";
import type { JobRow } from "../types";

export interface JobContext {
  job: JobRow;
  payload: Record<string, unknown>;
  log: (line: string) => void;
  progress: (p: number, message?: string) => void;
  /** Register a child process so a cancel can kill it. */
  track: (child: ChildProcess) => void;
  isCanceled: () => boolean;
}

export class CanceledError extends Error {
  constructor() {
    super("Canceled");
  }
}
