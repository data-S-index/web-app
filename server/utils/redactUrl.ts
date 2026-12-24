// Query parameters that let whoever holds them act as the user: password reset
// tokens, and the code and state ORCID sends back when signing in
const SECRET_PARAMS = /([?&](?:token|code|state)=)[^&#]*/gi;

/**
 * Hide secret query parameters in a URL. Use this for any URL that is logged.
 */
export function redactUrl(url: string): string {
  return url.replace(SECRET_PARAMS, "$1[redacted]");
}
