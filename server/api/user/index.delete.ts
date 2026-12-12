export default defineEventHandler(async (event) => {
  const session = await requireCurrentUserSession(event);
  const userId = session.user.id;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });

  if (!user) {
    throw createError({
      statusCode: 404,
      statusMessage: "User not found",
    });
  }

  await prisma.user.delete({
    where: { id: userId },
  });

  await invalidateUserDatasetsCache(userId);

  await clearUserSession(event);

  return { success: true };
});
