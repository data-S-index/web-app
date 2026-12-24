const CACHE_MAX_AGE_SECONDS = 60 * 60 * 24;

// Lets clients cache successful public API responses. This is a hook rather than
// a middleware because a header set before the handler runs would also end up on
// error responses. Nitro marks thrown errors as no-cache by itself.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("beforeResponse", (event) => {
    const url = event.node.req.url ?? "";

    if (!url.startsWith("/api/v1/")) return;
    if (event.node.res.headersSent || getResponseStatus(event) >= 400) return;
    if (getResponseHeader(event, "Cache-Control")) return;

    setHeader(
      event,
      "Cache-Control",
      `public, max-age=${CACHE_MAX_AGE_SECONDS}`,
    );
  });
});
