import { PrismaClient } from "../shared/generated/client";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});
const prisma = new PrismaClient({ adapter });

// Queues every dataset without a FUJI score, spacing each DOI prefix evenly through
// the queue. Same query as sql/fuji-job-seed.sql (explained there), without its limit.
const seedJobs = async () => {
  console.log("\n🌱 Seeding jobs for all datasets without a FUJI score...");
  const startTime = Date.now();

  // One statement, as the spacing has to be worked out across the whole queue
  const inserted = await prisma.$executeRaw`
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
    ON CONFLICT ("datasetId") DO NOTHING
  `;

  const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(
    `\n✅ Successfully seeded ${inserted.toLocaleString()} jobs in ${totalTime}s\n`,
  );
};

const main = async () => {
  // truncate the fuji_jobs table
  await prisma.$executeRaw`TRUNCATE TABLE "FujiJob" RESTART IDENTITY CASCADE`;

  await seedJobs();
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
