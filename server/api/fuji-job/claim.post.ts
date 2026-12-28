import { z } from "zod";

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

/**
 * POST /api/fuji-job/claim
 * Claims the oldest queued FUJI jobs and returns the datasets to score. Scoring
 * decisions (hardcoded shortcuts, FUJI calls, metric/software versions) are
 * made by the caller and reported back via /api/fuji-job/submit.
 *
 * Without a body, claims one job and returns it, or { status: "empty" }.
 * With { count }, claims up to that many and returns { jobs }, which is empty
 * when the queue is.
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
  const datasetIds = await claimNextJobs(count ?? 1);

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
