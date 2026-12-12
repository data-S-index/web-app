import type { User } from "#shared/generated/client";

/** Add a new user to search. A failure is logged and never blocks signup. */
export async function addUserToSearchIndex(
  user: Pick<User, "affiliation" | "familyName" | "givenName" | "id" | "orcid">,
) {
  try {
    await meilisearch.index("user").addDocuments([
      {
        id: user.id,
        name: `${user.givenName ?? ""} ${user.familyName ?? ""}`.trim(),
        affiliations: user.affiliation ? [user.affiliation] : [],
        nameIdentifiers: user.orcid ? [user.orcid] : [],
      },
    ]);
  } catch (error) {
    console.error("Error adding user to MeiliSearch index:", error);
  }
}
