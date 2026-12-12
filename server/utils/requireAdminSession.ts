export async function requireAdminSession(
  event: Parameters<typeof getCurrentUserSession>[0],
) {
  const session = await requireCurrentUserSession(event);

  if (session.user.admin !== true) {
    throw createError({
      statusCode: 403,
      statusMessage: "Forbidden",
    });
  }

  return session;
}
