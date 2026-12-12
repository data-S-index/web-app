import { z } from "zod";

const ORCID_SIGNUP_RATE_LIMIT = {
  maxRequests: 10,
  windowSeconds: 60 * 60,
  keyPrefix: "auth:orcid-signup:ip",
};

const bodySchema = z
  .object({
    emailAddress: loginEmailSchema,
    familyName: z.string().trim().max(100),
    givenName: z.string().trim().min(1).max(100),
  })
  .strict();

/**
 * Finish signing up after ORCID confirmed the iD. Creates an account with no
 * password, connected to that iD, so it signs in through ORCID.
 */
export default defineEventHandler(async (event) => {
  const rateLimit = await checkRateLimit(
    await getRateLimitIdentifier(event),
    ORCID_SIGNUP_RATE_LIMIT,
  );

  if (!rateLimit.allowed) {
    throw createError({
      statusCode: 429,
      statusMessage: "Too many attempts. Please try again later.",
    });
  }

  const flow = await readOrcidFlow(event);

  if (flow?.stage !== "signup" || !flow.orcid) {
    throw createError({
      statusCode: 410,
      statusMessage: "Your ORCID sign-in expired. Please start again.",
    });
  }

  const { orcid } = flow;
  const session = await getCurrentUserSession(event);

  if (session.user) {
    throw createError({
      statusCode: 409,
      statusMessage:
        "You're already signed in. Connect ORCID from your profile instead.",
    });
  }

  const body = await readValidatedBody(event, (b) => bodySchema.safeParse(b));

  if (!body.success) {
    throw createError({
      statusCode: 400,
      statusMessage: body.error.issues[0]?.message ?? "Invalid signup details",
    });
  }

  const { emailAddress, familyName, givenName } = body.data;

  const conflict = await findSignupConflict(emailAddress, orcid);

  if (conflict) throw conflict;

  let user;

  try {
    // One nested write, so a failure can't leave a user without their link
    user = await prisma.user.create({
      data: {
        anonymous: false,
        login: emailAddress,
        password: null,
        familyName,
        givenName,
        orcid,
        linkedAccounts: {
          create: { provider: "orcid", providerAccountId: orcid },
        },
      },
    });
  } catch (error) {
    // The same email or iD was registered a moment ago, so look up which
    if (isUniqueConstraintError(error)) {
      throw (await findSignupConflict(emailAddress, orcid)) ?? error;
    }

    throw error;
  }

  await addUserToSearchIndex(user);
  await createUserSession(event, user);
  await clearOrcidFlow(event);

  return { userId: user.id };
});

/**
 * The error to show when the iD or the email already has an account, or null.
 * The iD is checked first: when both are taken, as after submitting the form
 * twice, signing in with ORCID is what works.
 */
async function findSignupConflict(emailAddress: string, orcid: string) {
  const [existingUser, existingLink] = await Promise.all([
    prisma.user.findUnique({
      select: { id: true },
      where: { login: emailAddress },
    }),
    prisma.linkedAccount.findUnique({
      select: { id: true },
      where: {
        provider_providerAccountId: {
          provider: "orcid",
          providerAccountId: orcid,
        },
      },
    }),
  ]);

  if (existingLink) {
    return createError({
      statusCode: 409,
      statusMessage:
        "This ORCID iD already has an account. Sign in with ORCID instead.",
    });
  }

  // Accounts are never merged by email: the person has to sign in with their
  // password and connect ORCID from their profile instead
  if (existingUser) {
    return createError({
      statusCode: 409,
      statusMessage:
        "An account with this email address already exists. Sign in with your password, then connect ORCID from your profile.",
    });
  }

  return null;
}
