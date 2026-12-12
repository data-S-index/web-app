// Sign in with ORCID. GET /api/auth/orcid sends people to ORCID and back, then
// on to /login or /profile with ?orcid=<outcome> when there is something to say.

export type OrcidIntent = "link" | "signin";

/** How long someone has to come back from ORCID and finish signing up */
export const ORCID_FLOW_TTL_SECONDS = 30 * 60;

export const ORCID_OUTCOMES = [
  // Failures, shown on /login or /profile
  "cancelled",
  "expired",
  "error",
  "unavailable",
  // Connecting from /profile
  "linked",
  "taken",
  "already",
  "temporary",
] as const;

export type OrcidOutcome = (typeof ORCID_OUTCOMES)[number];

export type OrcidNotice = {
  color: "error" | "neutral" | "success";
  description: string;
  title: string;
};

const NOTICES: Record<OrcidOutcome, OrcidNotice> = {
  already: {
    color: "error",
    description:
      "Your account is already connected to another ORCID iD. Disconnect it first, then connect this one.",
    title: "A different ORCID iD is connected",
  },
  cancelled: {
    color: "neutral",
    description: "You left ORCID before finishing, so nothing changed.",
    title: "ORCID sign-in cancelled",
  },
  error: {
    color: "error",
    description:
      "ORCID couldn't confirm your iD. Please try again in a few moments.",
    title: "ORCID sign-in failed",
  },
  expired: {
    color: "error",
    description:
      "It took too long, or it was started in another tab. Please try again.",
    title: "ORCID sign-in timed out",
  },
  linked: {
    color: "success",
    description: "You can now sign in with ORCID.",
    title: "ORCID connected",
  },
  taken: {
    color: "error",
    description:
      "It's connected to another Scholar Data account. Sign in to that account to use it, or disconnect it there first.",
    title: "This ORCID iD is already in use",
  },
  temporary: {
    color: "error",
    description:
      "Temporary accounts can't be connected to ORCID. Sign out and sign in with ORCID to create a permanent account.",
    title: "ORCID needs a permanent account",
  },
  unavailable: {
    color: "error",
    description: "Please use your email address and password instead.",
    title: "ORCID sign-in isn't available",
  },
};

/** The notice for an ?orcid= query value, or null when it isn't one */
export function orcidOutcomeNotice(value: unknown): OrcidNotice | null {
  return typeof value === "string" &&
    (ORCID_OUTCOMES as readonly string[]).includes(value)
    ? NOTICES[value as OrcidOutcome]
    : null;
}

/** What /api/auth/orcid/pending returns to /signup/orcid */
export type OrcidPending = {
  familyName: string;
  givenName: string;
  orcid: string;
  // Prefill: the public email on their ORCID record, if any
  email: string;
};
