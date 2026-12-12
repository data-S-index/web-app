// The browser asks /api/_auth/session who is signed in. Leave the user out when
// their session is out of date, so pages show them as signed out too.
export default defineNitroPlugin(() => {
  sessionHooks.hook("fetch", async (session) => {
    if (session.user && !(await isCurrentSession(session))) {
      delete (session as { user?: unknown }).user;
    }
  });
});
