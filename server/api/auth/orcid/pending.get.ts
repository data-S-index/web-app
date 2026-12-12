import type { OrcidPending } from "#shared/utils/orcidSignIn";

/**
 * The ORCID sign-in waiting in this browser's sealed cookie, for
 * /signup/orcid. Only someone who just came back from ORCID holds that cookie.
 */
export default defineEventHandler(async (event): Promise<OrcidPending> => {
  const flow = await readOrcidFlow(event);

  if (flow?.stage !== "signup" || !flow.orcid) {
    throw createError({
      statusCode: 404,
      statusMessage: "No ORCID sign-in in progress",
    });
  }

  return {
    email: flow.orcidEmail ?? "",
    familyName: flow.familyName ?? "",
    givenName: flow.givenName ?? "",
    orcid: flow.orcid,
  };
});
