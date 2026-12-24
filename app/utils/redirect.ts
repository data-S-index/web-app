/**
 * Resolves an untrusted redirect target to an absolute URL on `origin`.
 * Returns null unless the target is a path on this site.
 *
 * The full URL is returned rather than its pathname, because a pathname such
 * as "//evil.com" (from "/.//evil.com") would be read as another host.
 */
export function safeRedirectUrl(
  target: unknown,
  origin: string,
): string | null {
  if (typeof target !== "string" || !target.startsWith("/")) return null;

  try {
    // Parsing catches "//evil.com", "/\evil.com" and "/<tab>/evil.com"
    const url = new URL(target, origin);

    return url.origin === origin ? url.href : null;
  } catch {
    return null;
  }
}
