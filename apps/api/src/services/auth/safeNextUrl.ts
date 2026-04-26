import { getAuthRedirectAllowlistHosts } from "../../config/env";

function allowlist(): Set<string> {
  return getAuthRedirectAllowlistHosts();
}

/**
 * Resolves a post-login `next` value against an allowlist. Invalid values fall back to the SPA home.
 */
export function getSafeNextUrl(
  next: string | undefined,
  options: { spaBaseUrl: string; defaultPath: string },
): string {
  const allow = allowlist();
  const fallback = new URL(options.defaultPath, options.spaBaseUrl).toString();
  if (next == null || next.trim().length === 0) {
    return fallback;
  }
  const t = next.trim();
  if (t.startsWith("/") && !t.startsWith("//")) {
    return new URL(t, options.spaBaseUrl).toString();
  }
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return fallback;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return fallback;
  }
  const hostKey = u.host.toLowerCase();
  if (allow.has(hostKey) || allow.has(u.hostname.toLowerCase())) {
    return u.toString();
  }
  return fallback;
}

export function isNextUrlAllowed(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const allow = allowlist();
  return allow.has(u.host.toLowerCase()) || allow.has(u.hostname.toLowerCase());
}
