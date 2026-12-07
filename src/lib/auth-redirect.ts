export const DEFAULT_AUTH_REDIRECT = "/dashboard";

/**
 * Only same-origin absolute paths may follow a completed sign-in. External
 * URLs and protocol-relative targets always fall back to the normal dashboard.
 */
export function safeAuthRedirect(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value.startsWith("/") || value.startsWith("//")) {
    return DEFAULT_AUTH_REDIRECT;
  }
  return value;
}
