import type { H3Event } from "h3";
import type { OrcidIntent, OrcidOutcome } from "#shared/utils/orcidSignIn";
import type { OrcidFlow } from "../../../utils/orcidSignIn";

/**
 * Sign in with ORCID, and connect ORCID from the profile page. One route
 * handles both legs of the round trip: without `code` it sends the person to
 * ORCID, and ORCID sends them back here with `code`, or with `error` when they
 * cancel. nuxt-auth-utils' OpenID Connect handler does the state, PKCE and
 * nonce checks.
 *
 * Query on the way out: intent (signin | link).
 *
 * Accounts are never matched by email, nor by User.orcid, which is unverified
 * text anyone can type in. Only a LinkedAccount row counts, so an ORCID iD only ever reaches an
 * account it was deliberately connected to.
 */
export default defineEventHandler(async (event) => {
  const config = orcidSignInConfig();
  const query = getQuery(event);
  const returning = query.code !== undefined || query.error !== undefined;

  if (!returning) {
    const intent: OrcidIntent = query.intent === "link" ? "link" : "signin";

    if (!config) return sendOutcome(event, intent, "unavailable");

    const { user } = await getCurrentUserSession(event);

    if (intent === "link" && !user) return sendRedirect(event, "/login");
    if (intent === "signin" && user) {
      return sendRedirect(event, `/users/${user.id}`);
    }

    // Temporary accounts may be deleted, which would take the link with them.
    // Read from the database: the session doesn't say which kind this is
    if (intent === "link" && user) {
      const account = await prisma.user.findUnique({
        select: { anonymous: true },
        where: { id: user.id },
      });

      if (account?.anonymous) return sendOutcome(event, intent, "temporary");
    }

    await startOrcidFlow(event, { intent, userId: user?.id });
  } else if (!config) {
    return sendOutcome(event, "signin", "unavailable");
  }

  const { clientId, clientSecret, endpoint, redirectUri } = config!;

  // Built per request: the handler mutates its config (it adds the openid
  // scope). The endpoints are given directly to skip a discovery fetch.
  const handler = defineOAuthOidcEventHandler<{
    family_name?: string;
    given_name?: string;
    sub?: string;
  }>({
    config: {
      clientId,
      clientSecret,
      openidConfig: {
        authorization_endpoint: `${endpoint}/oauth/authorize`,
        token_endpoint: `${endpoint}/oauth/token`,
        userinfo_endpoint: `${endpoint}/oauth/userinfo`,
      },
      redirectURL: redirectUri,
      scope: ["openid"],
    },
    // These get nuxt-auth-utils' portable copy of the event. The route's own
    // h3 event is used instead, which every helper here takes.
    onError: (_, error) => failOrcidSignIn(event, error),
    onSuccess: (_, { tokens, user }) =>
      completeOrcidSignIn(event, {
        familyName: user?.family_name ?? "",
        givenName: user?.given_name ?? "",
        // ORCID also puts the iD in the token response
        orcid: String(user?.sub ?? (tokens as { orcid?: string }).orcid ?? ""),
      }),
  });

  try {
    // nuxt/server handlers take the h3 event at runtime and convert it
    // themselves; only their types say otherwise
    return await handler(event as unknown as Parameters<typeof handler>[0]);
  } catch (error) {
    // A token request that fails with anything but a 4xx throws
    return failOrcidSignIn(event, error);
  }
});

function sendOutcome(
  event: H3Event,
  intent: OrcidIntent,
  outcome: OrcidOutcome,
) {
  return sendRedirect(event, orcidOutcomePath(intent, outcome));
}

async function failOrcidSignIn(event: H3Event, error: unknown) {
  const flow = await readOrcidFlow(event);
  const intent = flow?.intent ?? "signin";
  const message = error instanceof Error ? error.message : String(error);

  let outcome: OrcidOutcome = "error";

  if (getQuery(event).error === "access_denied") outcome = "cancelled";
  // The state cookie lasts ten minutes, so a slow return looks like this
  else if (message.includes("state mismatch")) outcome = "expired";

  // A cancel or timeout is normal; anything else may be a setup problem
  if (outcome === "error") {
    console.error(`ORCID ${intent} did not complete:`, message);
  }

  await clearOrcidFlow(event);

  return sendOutcome(event, intent, outcome);
}

async function completeOrcidSignIn(
  event: H3Event,
  identity: { familyName: string; givenName: string; orcid: string },
) {
  const flow = await readOrcidFlow(event);

  if (!flow) return sendOutcome(event, "signin", "expired");

  const orcid = identity.orcid.trim().toUpperCase();

  if (!isValidOrcid(orcid)) {
    return failOrcidSignIn(
      event,
      new Error(`ORCID returned an iD that isn't valid: ${identity.orcid}`),
    );
  }

  if (flow.intent === "link") return linkOrcid(event, flow, orcid);

  return signInWithOrcid(event, { ...identity, orcid });
}

async function linkOrcid(event: H3Event, flow: OrcidFlow, orcid: string) {
  const { user } = await getCurrentUserSession(event);

  await clearOrcidFlow(event);

  // Signed out or switched accounts while at ORCID
  if (!user || user.id !== flow.userId) {
    return sendOutcome(event, "link", "expired");
  }

  return sendOutcome(event, "link", await createLink(user.id, orcid));
}

async function createLink(
  userId: string,
  orcid: string,
): Promise<"already" | "linked" | "taken"> {
  const check = async () => {
    const [byOrcid, byUser] = await Promise.all([
      prisma.linkedAccount.findUnique({
        select: { userId: true },
        where: {
          provider_providerAccountId: {
            provider: "orcid",
            providerAccountId: orcid,
          },
        },
      }),
      prisma.linkedAccount.findUnique({
        select: { id: true },
        where: { userId_provider: { provider: "orcid", userId } },
      }),
    ]);

    if (byOrcid) return byOrcid.userId === userId ? "linked" : "taken";
    // A different iD has to be disconnected first, so one can't silently
    // replace another
    if (byUser) return "already";

    return null;
  };

  const existing = await check();

  if (existing) return existing;

  try {
    await prisma.$transaction([
      prisma.linkedAccount.create({
        data: { provider: "orcid", providerAccountId: orcid, userId },
      }),
      // Show it on the public profile, unless they already typed one in
      prisma.user.updateMany({
        where: { id: userId, OR: [{ orcid: null }, { orcid: "" }] },
        data: { orcid },
      }),
    ]);

    const user = await prisma.user.findUnique({ where: { id: userId } });

    // Temporary accounts are kept out of search
    if (user && !user.anonymous) await addUserToSearchIndex(user);

    return "linked";
  } catch (error) {
    // Another request connected one first
    if (isUniqueConstraintError(error)) return (await check()) ?? "taken";

    throw error;
  }
}

async function signInWithOrcid(
  event: H3Event,
  identity: { familyName: string; givenName: string; orcid: string },
) {
  const { orcid } = identity;

  const account = await prisma.linkedAccount.findUnique({
    include: { user: true },
    where: {
      provider_providerAccountId: {
        provider: "orcid",
        providerAccountId: orcid,
      },
    },
  });

  if (account) {
    if (isLoginDisabled(account.user.login)) {
      await clearOrcidFlow(event);

      return sendOutcome(event, "signin", "unavailable");
    }

    await createUserSession(event, account.user);
    await clearOrcidFlow(event);

    return sendRedirect(event, `/users/${account.user.id}`);
  }

  // A new person: ORCID doesn't share an email address by default, and every
  // account needs one, so they finish signing up at /signup/orcid
  const publicEmail = await fetchOrcidPublicEmail(orcid);

  await updateOrcidFlow(event, {
    familyName: identity.familyName.trim().slice(0, 100),
    givenName: identity.givenName.trim().slice(0, 100),
    orcid,
    orcidEmail: publicEmail ?? "",
    stage: "signup",
  });

  return sendRedirect(event, "/signup/orcid");
}
