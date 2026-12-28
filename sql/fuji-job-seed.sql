-- Queues datasets without a FUJI score, spacing each DOI prefix evenly through the
-- queue so the worker doesn't hit the same site many times in a row. A prefix with
-- 10% of the datasets comes up about every 10th job. Identifiers that aren't DOIs
-- are grouped by identifier type.
--
-- Jobs are claimed in "created" order, so each one is stamped 1 ms after the last.
-- Keep in step with scripts/seed-jobs.ts.
WITH "candidates" AS MATERIALIZED (
  SELECT
    d."id",
    COALESCE(substring(d."identifier" FROM '(10[.][0-9.]+)/'), d."identifierType") AS "prefix"
  FROM "Dataset" d
  LEFT JOIN "FujiScore" f ON d."id" = f."datasetId"
  WHERE f."datasetId" IS NULL
),
"prefixes" AS MATERIALIZED (
  SELECT "prefix", COUNT(*) AS "total", RANDOM() AS "offset"
  FROM "candidates"
  GROUP BY "prefix"
),
"spread" AS (
  SELECT
    c."id",
    (ROW_NUMBER() OVER (PARTITION BY c."prefix" ORDER BY RANDOM()) - p."offset") / p."total" AS "position"
  FROM "candidates" c
  JOIN "prefixes" p ON p."prefix" = c."prefix"
),
"ordered" AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "position", "id") AS "n"
  FROM "spread"
)
INSERT INTO "FujiJob" ("datasetId", "created", "updated")
SELECT "id", NOW() + ("n" - 1) * INTERVAL '1 millisecond', NOW()
FROM "ordered"
ORDER BY "n"
LIMIT 1000000
ON CONFLICT ("datasetId") DO NOTHING;
