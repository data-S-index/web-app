export default defineEventHandler(async (event) => {
  const session = await requireCurrentUserSession(event);

  const { user } = session;
  const userId = user.id;

  const userData = await prisma.user.findUnique({
    where: {
      id: userId,
    },
    select: {
      id: true,
      anonymous: true,
      login: true,
      givenName: true,
      familyName: true,
      additionalNames: true,
      affiliation: true,
      homePage: true,
      orcid: true,
      areasOfInterest: true,
      created: true,
      updated: true,
      // Read only to work out hasPassword below, never returned
      password: true,
      linkedAccounts: {
        select: { providerAccountId: true },
        where: { provider: "orcid" },
      },
    },
  });

  if (!userData) {
    throw createError({
      statusCode: 404,
      statusMessage: "User not found",
    });
  }

  const { linkedAccounts, password, ...profile } = userData;

  return {
    ...profile,
    hasPassword: password !== null,
    // The iD they sign in with. `orcid` is the one shown on their profile.
    linkedOrcid: linkedAccounts[0]?.providerAccountId ?? null,
  };
});
