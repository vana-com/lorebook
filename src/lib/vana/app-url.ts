/**
 * A Vercel preview returns people to itself. `APP_URL` names the registered app,
 * which is production, and a person sent there has no session cookie for the
 * request they started. The branch host is the stable link a preview is shared
 * by. Production and local runs always use `APP_URL`.
 */
export function previewOrigin(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  if (env.VERCEL_ENV !== "preview") return undefined;
  const host = env.VERCEL_BRANCH_URL?.trim() || env.VERCEL_URL?.trim();
  return host ? `https://${host}` : undefined;
}

export function resolveAppUrl(
  rawAppUrl: string,
  returnOrigin?: string,
): {
  appUrl: string;
  returnOrigin: string;
  returnUrl: string;
} {
  let appUrl: URL;
  try {
    appUrl = new URL(rawAppUrl);
  } catch {
    throw new Error("APP_URL must be a valid HTTP or HTTPS URL.");
  }
  if (appUrl.protocol !== "http:" && appUrl.protocol !== "https:") {
    throw new Error("APP_URL must be a valid HTTP or HTTPS URL.");
  }

  const origin = returnOrigin ? new URL(returnOrigin).origin : appUrl.origin;
  return {
    appUrl: appUrl.toString(),
    returnOrigin: origin,
    returnUrl: new URL("/connect/return", origin).toString(),
  };
}
