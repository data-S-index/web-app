/**
 * Decode a URL-encoded value, or return it unchanged when it isn't valid
 * encoding (e.g. a literal %), where decodeURIComponent would throw.
 */
export function safeDecode(input: string): string {
  try {
    return decodeURIComponent(input);
  } catch {
    return input;
  }
}

/**
 * Normalize a DOI string so that it can be consistently used for lookups.
 *
 * - Decodes URL-encoded values (e.g. %2F)
 * - Trims whitespace
 * - Strips common DOI URL prefixes (https://doi.org/, doi:, etc.)
 * - Lowercases the remaining identifier
 */
export default function normalizeDoi(input: string): string {
  const rawDoi = safeDecode(input).trim();

  const lowerRaw = rawDoi.toLowerCase();
  const DOI_PREFIXES = [
    "https://doi.org/",
    "http://doi.org/",
    "https://dx.doi.org/",
    "http://dx.doi.org/",
    "doi.org/",
    "doi:",
  ];

  let normalizedDoi = lowerRaw;
  for (const prefix of DOI_PREFIXES) {
    if (normalizedDoi.startsWith(prefix)) {
      normalizedDoi = normalizedDoi.slice(prefix.length);
      break;
    }
  }

  return normalizedDoi.trim();
}
