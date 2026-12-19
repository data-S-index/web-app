/**
 * Calculate the d-index of the NCI General Commons datasets now, instead of
 * waiting for update-d-index.ts to get through the jobs queued before them.
 * Run import-nci-gc-datasets.ts --commit first: it saves the FAIR scores and
 * queues the jobs.
 *
 * Dry run by default: reads the database and prints what would be calculated.
 *
 *   pnpm tsx scripts/custom/nci-gc/update-nci-gc-d-index.ts
 *   pnpm tsx scripts/custom/nci-gc/update-nci-gc-d-index.ts --commit
 *
 * Options:
 *   --scores <path>   FAIR scores ndjson listing the datasets (default:
 *                     ~/Downloads/nci_gc_fair_scores.ndjson)
 *   --commit          Write to the database in DATABASE_URL
 *
 * Only datasets with a queued DIndexJob are calculated. The job is claimed
 * first, as in update-d-index.ts, so both can run at the same time, and it is
 * queued again if the calculation fails.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parseArgs } from "util";
import { prisma, processDataset } from "../../schedule/update-d-index";

const { values: args } = parseArgs({
  options: {
    scores: {
      type: "string",
      default: path.join(
        os.homedir(),
        "Downloads",
        "nci_gc_fair_scores.ndjson",
      ),
    },
    commit: { type: "boolean", default: false },
  },
});

const main = async () => {
  const identifiers = fs
    .readFileSync(args.scores, "utf-8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => (JSON.parse(line) as { identifier: string }).identifier);

  const { host, pathname } = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Database: ${host}${pathname}`);

  const datasets = await prisma.dataset.findMany({
    where: {
      identifierType: "phs_accession",
      identifier: { in: identifiers },
    },
    orderBy: { id: "asc" },
    select: {
      id: true,
      identifier: true,
      fujiScore: { select: { score: true } },
    },
  });
  const jobs = await prisma.dIndexJob.findMany({
    where: { datasetId: { in: datasets.map(({ id }) => id) } },
    select: { datasetId: true },
  });
  const queued = new Set(jobs.map(({ datasetId }) => datasetId));
  const unscored = datasets.filter(({ fujiScore }) => fujiScore?.score == null);

  console.log(
    `${identifiers.length} datasets in the file, ${datasets.length} in the database, ${datasets.length - unscored.length} with a FAIR score, ${queued.size} queued`,
  );

  // Without its FAIR score a dataset would get a d-index that is too low
  if (datasets.length !== identifiers.length || unscored.length > 0) {
    throw new Error(
      "Datasets or FAIR scores are missing from the database. Run import-nci-gc-datasets.ts --commit first.",
    );
  }

  if (!args.commit) {
    console.log("\nDry run: nothing was written. Use --commit to write.");

    return;
  }

  let updated = 0;
  const failed: string[] = [];
  for (const { id, identifier } of datasets) {
    if (!queued.has(id)) continue;

    // Already claimed by update-d-index.ts in the meantime
    const { count } = await prisma.dIndexJob.deleteMany({
      where: { datasetId: id },
    });
    if (count === 0) continue;

    try {
      await processDataset(id);
      updated++;
    } catch (error) {
      console.error(`${identifier} failed:`, error);
      failed.push(identifier);
      await prisma.dIndexJob.createMany({
        data: [{ datasetId: id }],
        skipDuplicates: true,
      });
    }
  }

  console.log(`\n✅ D-index updated for ${updated} datasets`);
  if (failed.length > 0) {
    throw new Error(`Failed and queued again: ${failed.join(", ")}`);
  }
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
