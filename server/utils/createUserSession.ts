import type { H3Event } from "h3";
import type { User } from "#shared/generated/client";

const PROD_DISABLED_LOGINS = new Set(["lonesomevermouth"]);

/** True for accounts that can't sign in to the published site */
export function isLoginDisabled(login: string) {
  return !import.meta.dev && PROD_DISABLED_LOGINS.has(login);
}

/**
 * Start a session for a user who has already proven who they are. Every
 * sign-in method (password, ORCID) goes through here so the session always
 * carries the same fields.
 */
export async function createUserSession(
  event: H3Event,
  user: Pick<
    User,
    "admin" | "familyName" | "givenName" | "id" | "login" | "password"
  >,
) {
  await replaceUserSession(event, {
    loggedInAt: new Date(),
    // Never sent to the browser
    secure: {
      passwordFingerprint: await getPasswordFingerprint(user.password),
    },
    user: {
      id: user.id,
      login: user.login,
      familyName: user.familyName,
      givenName: user.givenName,
      admin: user.admin,
    },
    userSessionField: "",
  });
}
