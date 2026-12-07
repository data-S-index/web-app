// DOI prefixes for partner repositories we want to track separately
// (these are also exempt from rate limiting on the v1 by-doi endpoints)
export const PHYSIONET_DOI_PREFIX = "10.13026";
export const NIH_SPARC_PREFIX = "10.26275";
// The Cancer Imaging Archive
export const TCIA_DOI_PREFIX = "10.7937";

export type DoiSource = "physionet" | "sparc" | "tcia" | "other";

// Match on the full registrant prefix so e.g. "10.79371/..." isn't
// mistaken for "10.7937"
const hasPrefix = (doi: string, prefix: string) =>
  doi.startsWith(`${prefix}/`);

export function getDoiSource(normalizedDoi: string): DoiSource {
  if (hasPrefix(normalizedDoi, PHYSIONET_DOI_PREFIX)) return "physionet";
  if (hasPrefix(normalizedDoi, NIH_SPARC_PREFIX)) return "sparc";
  if (hasPrefix(normalizedDoi, TCIA_DOI_PREFIX)) return "tcia";

  return "other";
}
