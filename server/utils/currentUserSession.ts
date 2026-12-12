import { createHmac } from "crypto";
import type { H3Event } from "h3";
import type { UserSession, UserSessionRequired } from "#auth-utils";
import { deriveSecret } from "nuxt/server";

/**
 * Identifies a user's current password without revealing it. Kept in their
 * session, so every older session stops working once the password changes.
 * Accounts made through ORCID have no password, so they get a fixed value that
 * changes when they first set one.
 */
export async function getPasswordFingerprint(passwordHash: string | null) {
  const secret = await deriveSecret("scholardata:password-fingerprint");

  return createHmac("sha256", secret)
    .update(passwordHash ?? "no-password")
    .digest("base64url");
}

/** False once the password has changed or the account has been deleted */
export async function isCurrentSession(session: UserSession) {
  const fingerprint = session.secure?.passwordFingerprint;

  if (!session.user || !fingerprint) return false;

  const user = await prisma.user.findUnique({
    select: { password: true },
    where: { id: session.user.id },
  });

  return (
    user !== null &&
    fingerprint === (await getPasswordFingerprint(user.password))
  );
}

/**
 * The session, without its user when it is out of date. Use this and
 * requireCurrentUserSession instead of nuxt-auth-utils' getUserSession and
 * requireUserSession, which accept a session from before a password reset.
 */
export async function getCurrentUserSession(
  event: H3Event,
): Promise<UserSession> {
  const session = await getUserSession(event);

  if (!session.user || (await isCurrentSession(session))) return session;

  return { ...session, user: undefined };
}

/** The session of a signed-in user, or a 401 */
export async function requireCurrentUserSession(
  event: H3Event,
): Promise<UserSessionRequired> {
  const session = await getCurrentUserSession(event);

  if (!session.user) {
    throw createError({ statusCode: 401, statusMessage: "Unauthorized" });
  }

  return { ...session, user: session.user };
}
