import { z } from "zod";
import { HARDCODED_PUBLISHER_ID_SCORES } from "../../../scripts/schedule/hardcoded-fuji-scores";

const MAX_CLAIM_COUNT = 1000;

const claimSchema = z
  .object({
    count: z.number().int().min(1).max(MAX_CLAIM_COUNT).optional(),
  })
  .nullish();

// The CTE is materialized so the LIMIT is applied exactly once. As a plain
// IN (...) subquery it could be re-run by the planner and delete extra jobs.
async function claimNextJobs(count: number): Promise<number[]> {
  const rows = await prisma.$queryRaw<{ datasetId: number }[]>`
    WITH "next" AS MATERIALIZED (
      SELECT "datasetId" FROM "FujiJob"
      ORDER BY "created" ASC
      LIMIT ${count}
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM "FujiJob"
    USING "next"
    WHERE "FujiJob"."datasetId" = "next"."datasetId"
    RETURNING "FujiJob"."datasetId"
  `;

  return rows.map((row) => Number(row.datasetId));
}

// How many of the oldest jobs to look through for a prefix that isn't cooling down
const COOLDOWN_WINDOW = 500;

// Another worker can take the chosen job first, in which case we choose again
const MAX_CLAIM_ATTEMPTS = 3;

interface QueuedJob {
  datasetId: number;
  // Both null when the dataset no longer exists
  prefix: string | null;
  publisherId: string | null;
}

// Prefixes are worked out the same way as in sql/fuji-job-seed.sql
async function oldestJobs(): Promise<QueuedJob[]> {
  return prisma.$queryRaw<QueuedJob[]>`
    WITH "oldest" AS MATERIALIZED (
      SELECT "datasetId", "created" FROM "FujiJob"
      ORDER BY "created" ASC
      LIMIT ${COOLDOWN_WINDOW}
    )
    SELECT
      o."datasetId",
      COALESCE(substring(d."identifier" FROM '(10[.][0-9.]+)/'), d."identifierType") AS "prefix",
      d."publisherId"
    FROM "oldest" o
    LEFT JOIN "Dataset" d ON d."id" = o."datasetId"
    ORDER BY o."created" ASC
  `;
}

// Claims the oldest of these jobs that is still queued
async function claimOneOf(datasetIds: number[]): Promise<number | null> {
  const rows = await prisma.$queryRaw<{ datasetId: number }[]>`
    WITH "next" AS MATERIALIZED (
      SELECT "datasetId" FROM "FujiJob"
      WHERE "datasetId" = ANY(${datasetIds}::int[])
      ORDER BY "created" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM "FujiJob"
    USING "next"
    WHERE "FujiJob"."datasetId" = "next"."datasetId"
    RETURNING "FujiJob"."datasetId"
  `;

  return rows[0] ? Number(rows[0].datasetId) : null;
}

// Jobs that never reach the publisher's site: the worker gives hardcoded publishers
// a fixed score, and skips datasets that no longer exist
const skipsCooldown = (job: QueuedJob) =>
  job.prefix === null ||
  (job.publisherId ?? "") in HARDCODED_PUBLISHER_ID_SCORES;

// Claims the oldest job whose DOI prefix isn't cooling down
async function claimNextJobWithCooldown(): Promise<
  { datasetIds: number[] } | { retryAfterMs: number }
> {
  for (let attempt = 1; attempt <= MAX_CLAIM_ATTEMPTS; attempt++) {
    const queued = await oldestJobs();
    if (queued.length === 0) return { datasetIds: [] };

    // Prefixes of the jobs ahead of the first one that needs no cooldown
    const firstFree = queued.findIndex(skipsCooldown);
    const ahead = firstFree === -1 ? queued : queued.slice(0, firstFree);
    const prefixes = [...new Set(ahead.map((job) => job.prefix!))];

    let candidates = queued.filter(skipsCooldown);

    if (prefixes.length > 0) {
      let reservation: PrefixReservation;
      try {
        reservation = await reserveFujiPrefix(prefixes);
      } catch (error) {
        // Keep scoring without the cooldown, as the seed already spaces prefixes out
        console.error("FUJI prefix cooldown check failed:", error);

        return { datasetIds: await claimNextJobs(1) };
      }

      const { prefix } = reservation;
      if (prefix !== null) {
        candidates = ahead.filter((job) => job.prefix === prefix);
      } else if (candidates.length === 0) {
        return { retryAfterMs: reservation.retryAfterMs };
      }
    }

    const datasetId = await claimOneOf(candidates.map((job) => job.datasetId));
    if (datasetId !== null) return { datasetIds: [datasetId] };
  }

  return { retryAfterMs: 1000 };
}

/**
 * POST /api/fuji-job/claim
 * Claims the oldest queued FUJI jobs and returns the datasets to score. Scoring
 * decisions (hardcoded shortcuts, FUJI calls, metric/software versions) are
 * made by the caller and reported back via /api/fuji-job/submit.
 *
 * Without a body, claims one job and returns it, or { status: "empty" }. Jobs
 * whose DOI prefix was claimed moments ago are passed over. If that leaves none,
 * responds 429 with a Retry-After header.
 * With { count }, claims up to that many and returns { jobs }, which is empty
 * when the queue is. This ignores the prefix cooldown, so it's only for callers
 * that don't send the datasets to FUJI.
 */
export default defineEventHandler(async (event) => {
  requireFujiJobSecret(event);

  const body = await readValidatedBody(event, (b) => claimSchema.safeParse(b));

  if (!body.success) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid claim payload",
    });
  }

  const count = body.data?.count;
  const claim =
    count === undefined
      ? await claimNextJobWithCooldown()
      : { datasetIds: await claimNextJobs(count) };

  if ("retryAfterMs" in claim) {
    // An error status, so workers that don't know about the cooldown back off too
    setResponseHeader(
      event,
      "Retry-After",
      Math.ceil(claim.retryAfterMs / 1000),
    );
    throw createError({
      statusCode: 429,
      statusMessage: "All queued prefixes are cooling down",
    });
  }

  const { datasetIds } = claim;

  const datasets = datasetIds.length
    ? await prisma.dataset.findMany({
        where: { id: { in: datasetIds } },
        select: { id: true, identifier: true, publisherId: true },
      })
    : [];
  const datasetsById = new Map(
    datasets.map((dataset) => [dataset.id, dataset]),
  );

  const jobs = datasetIds.map((datasetId) => {
    const dataset = datasetsById.get(datasetId);

    if (!dataset) {
      return {
        status: "skipped" as const,
        datasetId,
        reason: "Dataset not found",
      };
    }

    return {
      status: "pending" as const,
      datasetId,
      identifier: dataset.identifier,
      publisherId: dataset.publisherId,
    };
  });

  if (count !== undefined) return { jobs };

  return jobs[0] ?? { status: "empty" as const };
});
