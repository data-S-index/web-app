/**
 * Disconnect ORCID from the signed-in account. Refused for an account with no
 * password, which would have no way left to sign in.
 */
export default defineEventHandler(async (event) => {
  const session = await requireCurrentUserSession(event);

  const user = await prisma.user.findUnique({
    select: { password: true },
    where: { id: session.user.id },
  });

  if (!user) {
    throw createError({ statusCode: 404, statusMessage: "User not found" });
  }

  if (user.password === null) {
    throw createError({
      statusCode: 409,
      statusMessage:
        "Set a password before disconnecting ORCID, or you won't be able to sign in.",
    });
  }

  const { count } = await prisma.linkedAccount.deleteMany({
    where: { provider: "orcid", userId: session.user.id },
  });

  return { unlinked: count > 0 };
});
