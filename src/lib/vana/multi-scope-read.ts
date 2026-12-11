import { DataPointDeletedError } from "@opendatalabs/vana-sdk";
import { PersonalServerReadError } from "@opendatalabs/vana-sdk/server";

/** Reads in flight at once. The owner's Personal Server may be one browser tab. */
export const SCOPE_READ_CONCURRENCY = 4;
/** Ends the reads well inside the read route's 300 second limit. */
export const SCOPE_READ_TIMEOUT_MS = 240_000;

/**
 * Read every scope and return the ones that hold data, keyed by scope.
 *
 * The first successful read runs alone: it also pays the grant's one-time
 * registration fee, and reads beside it would be charged that fee too and
 * refused. The rest run a few at a time. Each payment carries its own nonce,
 * which the gateway needs to be unique, not in order.
 *
 * A scope the owner has no data for is left out, so one empty stream does not
 * lose the whole page. Any other failure is thrown and stops the reads that are
 * left, so they are not paid for. The case where no scope holds data throws too.
 */
export async function readPresentScopes(
  scopes: readonly string[],
  read: (scope: string, signal: AbortSignal) => Promise<unknown>,
  options: { concurrency?: number; timeoutMs?: number } = {},
): Promise<Record<string, unknown>> {
  const timeoutMs = options.timeoutMs ?? SCOPE_READ_TIMEOUT_MS;
  const data: Record<string, unknown> = {};
  const queue = [...scopes];
  const stop = new AbortController();
  let absent: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Reads the next scope. False when it holds no data. */
  async function readNext(): Promise<boolean> {
    const scope = queue.shift() as string;
    try {
      data[scope] = await read(scope, stop.signal);
      return true;
    } catch (error) {
      if (!isAbsentScopeError(error)) throw error;
      absent = error;
      return false;
    }
  }
  async function drain(): Promise<void> {
    while (queue.length > 0 && !stop.signal.aborted) await readNext();
  }
  async function readAll(): Promise<void> {
    while (queue.length > 0 && !stop.signal.aborted) {
      if (await readNext()) break;
    }
    const readers = options.concurrency ?? SCOPE_READ_CONCURRENCY;
    await Promise.all(Array.from({ length: readers }, drain));
  }
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new PersonalServerReadError("The Personal Server reads ran out of time.", 504)),
      timeoutMs,
    );
  });

  try {
    await Promise.race([readAll(), timeout]);
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
  if (Object.keys(data).length === 0) {
    throw absent ?? new PersonalServerReadError("Lorebook requested no data types.", 400);
  }
  return data;
}

/**
 * The codes a Personal Server sends with a 404 when it holds nothing for a
 * scope, as `error` or `error.errorCode`. Matched as text because the SDK keeps
 * only the first 500 characters of the body.
 */
const NO_DATA_BODY = /"(?:error|errorCode)"\s*:\s*"(?:STREAM_DATA_)?NOT_FOUND"/;

/**
 * Only the Personal Server's own answer counts. Any other 404 can mean that
 * the owner's server is out of reach, and must stay an error.
 */
function isAbsentScopeError(error: unknown): boolean {
  if (error instanceof DataPointDeletedError) return true;
  return (
    error instanceof PersonalServerReadError &&
    error.status === 404 &&
    NO_DATA_BODY.test(String(error.details?.body))
  );
}
