export default defineEventHandler(async (event) => {
  await requireAdminSession(event);

  const users = await prisma.user.findMany({
    where: {
      anonymous: false,
    },
    select: {
      id: true,
      login: true,
      givenName: true,
      familyName: true,
      created: true,
      // Only a linked account proves the ORCID iD is theirs. User.orcid is free text.
      linkedAccounts: {
        where: { provider: "orcid" },
        select: { providerAccountId: true },
      },
    },
    orderBy: {
      created: "desc",
    },
  });

  if (!users) {
    throw createError({
      statusCode: 404,
      statusMessage: "No users found",
    });
  }

  return users.map(({ linkedAccounts, ...user }) => ({
    ...user,
    linkedOrcid: linkedAccounts[0]?.providerAccountId ?? null,
  }));
});
