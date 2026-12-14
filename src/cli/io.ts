import * as ansi from "../render/ansi.js";
import { VERSION } from "../version.js";

/** Exit codes: 1 means a gate failed (or check-image found errors), 2 means shipcard could not run. */
export const EXIT_OK = 0;
export const EXIT_GATE_FAILED = 1;
export const EXIT_ERROR = 2;

export function emitError(json: boolean, code: string, message: string, hint?: string): void {
  if (json) {
    const body = {
      tool: "shipcard",
      version: VERSION,
      error: hint ? { code, message, hint } : { code, message },
    };
    process.stdout.write(JSON.stringify(body, null, 2) + "\n");
    return;
  }
  process.stderr.write(ansi.red(`shipcard: ${message}\n`));
  if (hint) process.stderr.write(ansi.dim(`hint: ${hint}\n`));
}

/**
 * Exit once stdout and stderr have flushed. On a pipe (`shipcard --json | jq`)
 * writes are asynchronous, and a bare process.exit() cuts the output off at 64 KB.
 */
export async function exitAfterFlush(code: number): Promise<never> {
  const flushed = (stream: NodeJS.WriteStream) =>
    new Promise<void>((resolve) => stream.write("", () => resolve()));
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
  process.exit(code);
}
