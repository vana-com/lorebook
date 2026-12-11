import { DataPointDeletedError } from "@opendatalabs/vana-sdk";
import { PersonalServerReadError } from "@opendatalabs/vana-sdk/server";

/**
 * Read each scope in turn and return the ones that hold data, keyed by scope.
 *
 * One at a time on purpose: each read can settle its own escrow payment, and
 * the owner's Personal Server may be a browser tab. A scope the owner has no
 * data for is left out, so one empty stream does not lose the whole page. Any
 * other failure is thrown, and so is the case where no scope holds data.
 */
export async function readPresentScopes(
  scopes: readonly string[],
  read: (scope: string) => Promise<unknown>,
): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = {};
  let absent: unknown;
  for (const scope of scopes) {
    try {
      data[scope] = await read(scope);
    } catch (error) {
      if (!isAbsentScopeError(error)) throw error;
      absent = error;
    }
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
