/** A bare ORCID iD, e.g. 0000-0002-1825-0097 */
export const ORCID_PATTERN = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

/**
 * True for a bare ORCID iD whose check digit is right (ISO 7064 mod 11-2).
 */
export function isValidOrcid(value: string): boolean {
  if (!ORCID_PATTERN.test(value)) return false;

  const digits = value.replace(/-/g, "");
  let total = 0;

  for (let i = 0; i < 15; i++) {
    total = (total + Number(digits[i])) * 2;
  }

  const result = (12 - (total % 11)) % 11;

  return digits[15] === (result === 10 ? "X" : String(result));
}

export const orcidUrl = (orcid: string) => `https://orcid.org/${orcid}`;
