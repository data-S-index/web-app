/**
 * Public. Tells the login, signup and profile pages which sign-in methods are
 * available, so a button only shows when it can work.
 */
export default defineEventHandler(() => {
  const { maintenanceMode } = useRuntimeConfig().public;

  return { orcid: !maintenanceMode && orcidSignInConfig() !== null };
});
