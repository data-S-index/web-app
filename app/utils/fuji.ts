// figshare's firewall sometimes returns 403 to F-UJI, so the landing-page
// checks fail and the score drops (57.69 when reachable, 50 when blocked).
// Until the worker records this, infer it from the DOI prefix and score.
const FIGSHARE_DOI_PREFIX = "10.6084/";
const FIGSHARE_REACHABLE_SCORE = 57.69;

export const FUJI_PARTIAL_SCORE_NOTE =
  "F-UJI couldn't read this dataset's landing page during evaluation, so some checks may be missing from this score.";

export function isFujiScoreLikelyPartial(
  identifier: string | null | undefined,
  score: number | null | undefined,
): boolean {
  if (!identifier || score === null || score === undefined) return false;
  return (
    identifier.toLowerCase().startsWith(FIGSHARE_DOI_PREFIX) &&
    score < FIGSHARE_REACHABLE_SCORE
  );
}
