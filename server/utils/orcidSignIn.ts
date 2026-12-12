import type { H3Event, SessionConfig } from "h3";
import { deriveSecret } from "nuxt/server";
import { z } from "zod";
import {
  ORCID_FLOW_TTL_SECONDS,
  type OrcidIntent,
  type OrcidOutcome,
} from "#shared/utils/orcidSignIn";

const FLOW_COOKIE = "scholardata-orcid-flow";

/** An email address as stored in User.login: trimmed and lowercase */
export const loginEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"));

/**
 * ORCID settings, or null when the client ID or secret is missing. Then the
 * ORCID buttons are hidden and the route refuses to start.
 */
export function orcidSignInConfig() {
  const { orcid } = useRuntimeConfig();

  if (!orcid.clientId || !orcid.clientSecret) {
    return null;
  }

  // https://orcid.org or https://sandbox.orcid.org
  const endpoint = (orcid.endpoint || "https://orcid.org").replace(/\/+$/, "");

  return {
    clientId: orcid.clientId,
    clientSecret: orcid.clientSecret,
    endpoint,
    // pub.orcid.org or pub.sandbox.orcid.org
    publicApi: endpoint.replace("://", "://pub."),
    redirectUri: orcid.redirectUri || undefined,
  };
}

/**
 * One ORCID attempt, kept in its own sealed cookie so the browser can't read
 * or change it. It carries what the round trip to ORCID can't: whether this is
 * a sign in or a link, and for a link, which account. After ORCID it holds the
 * confirmed iD until the person finishes signing up.
 */
export type OrcidFlow = {
  intent: OrcidIntent;
  // link: the signed-in account the iD is being added to
  userId?: string;
  // Set when ORCID sends a new person back
  stage?: "signup";
  orcid?: string;
  givenName?: string;
  familyName?: string;
  // Only prefills the signup form. Never used to match an account.
  orcidEmail?: string;
};

// Uses h3's own session helpers (auto-imported), which take the h3 event every
// route here gets. Sealed with a secret derived from
// NUXT_APP_SECRET just for this cookie
async function flowConfig(): Promise<SessionConfig> {
  return {
    cookie: {
      httpOnly: true,
      path: "/",
      // Lax so the cookie comes back on the redirect from ORCID
      sameSite: "lax",
      secure: !import.meta.dev,
    },
    maxAge: ORCID_FLOW_TTL_SECONDS,
    name: FLOW_COOKIE,
    password: await deriveSecret("scholardata:orcid-flow"),
  };
}

export async function startOrcidFlow(event: H3Event, flow: OrcidFlow) {
  const config = await flowConfig();
  const session = await getSession<Partial<OrcidFlow>>(event, config);

  // h3 counts the lifetime from when a still-valid cookie was made, so a new
  // attempt resets it to get the full time
  session.createdAt = Date.now();
  session.data = { ...flow };

  await updateSession(event, config);
}

export async function readOrcidFlow(event: H3Event): Promise<OrcidFlow | null> {
  // Reading with no cookie would create an empty one
  if (!getCookie(event, FLOW_COOKIE)) return null;

  const { data } = await getSession<Partial<OrcidFlow>>(
    event,
    await flowConfig(),
  );

  if (data.intent !== "signin" && data.intent !== "link") return null;

  return data as OrcidFlow;
}

export async function updateOrcidFlow(
  event: H3Event,
  update: Partial<OrcidFlow>,
) {
  await updateSession(event, await flowConfig(), update);
}

export async function clearOrcidFlow(event: H3Event) {
  await clearSession(event, await flowConfig());
}

/** Where to send someone with an outcome: back to the page they started on */
export function orcidOutcomePath(intent: OrcidIntent, outcome: OrcidOutcome) {
  return intent === "link"
    ? `/profile?orcid=${outcome}`
    : `/login?orcid=${outcome}`;
}

const orcidEmailsSchema = z.object({
  email: z
    .array(
      z.object({
        email: z.string().nullish(),
        primary: z.boolean().nullish(),
      }),
    )
    .nullish(),
});

/**
 * The email someone made public on their ORCID record, if any. Most people
 * keep it private, and any failure counts as none: it only fills in a form.
 */
export async function fetchOrcidPublicEmail(
  orcid: string,
): Promise<string | null> {
  const config = orcidSignInConfig();

  if (!config) return null;

  try {
    const response = await $fetch<unknown>(
      `${config.publicApi}/v3.0/${orcid}/email`,
      { headers: { Accept: "application/json" }, timeout: 5000 },
    );
    const entries = orcidEmailsSchema.safeParse(response).data?.email ?? [];
    const pick = entries.find((entry) => entry.primary) ?? entries[0];
    const email = loginEmailSchema.safeParse(pick?.email ?? "");

    return email.success ? email.data : null;
  } catch (error) {
    console.warn(
      "Could not read the public email from ORCID:",
      error instanceof Error ? error.message : error,
    );

    return null;
  }
}
