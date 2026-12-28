import { realpathSync } from "fs";
import { fileURLToPath } from "url";
import { PrismaClient } from "../../shared/generated/client";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";
import {
  notifyRunFailure,
  notifyRunProgress,
  notifyRunResult,
} from "./notify-discord";

const JOB_NAME = "D-index update";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
export const prisma = new PrismaClient({ adapter });

const FT_DEFAULT = 13.46;
const CTw_DEFAULT = 1.0;
const MTw_DEFAULT = 1.0;

// New jobs keep getting queued during a run, so re-count the queue this often for the ETA
const QUEUE_REFRESH_INTERVAL_MS = Number(
  process.env.D_INDEX_QUEUE_REFRESH_MS ?? 5 * 60 * 1000,
);

// Post a checkpoint to Discord each time this many more datasets are done
const PROGRESS_REPORT_EVERY = Number(
  process.env.D_INDEX_PROGRESS_REPORT_EVERY ?? 100_000,
);

// Ride out short database outages instead of ending the run
const MAX_CONSECUTIVE_CLAIM_FAILURES = 5;
const CLAIM_RETRY_DELAY_MS = 5_000;

const ts = () => new Date().toISOString();

// Time for a single dataset, e.g. "0.4s"
const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;

  return `${seconds}s`;
}

function datasetIndexSingle(
  Fi: number,
  Ciw: number,
  Miw: number,
  FT: number,
  CTw: number,
  MTw: number,
): number {
  const ft = FT > 0 ? FT : FT_DEFAULT;
  const ctw = CTw > 0 ? CTw : CTw_DEFAULT;
  const mtw = MTw > 0 ? MTw : MTw_DEFAULT;

  return (Fi / ft + Ciw / ctw + Miw / mtw) / 3.0;
}

function computeDIndexTimeSeries(
  Fi: number,
  citations: { year: number; weight: number }[],
  mentions: { year: number; weight: number }[],
  pubyear: number | null,
  FT: number,
  CTw: number,
  MTw: number,
): { year: number; score: number }[] {
  const events: {
    year: number;
    type: "citation" | "mention";
    weight: number;
  }[] = [];

  for (const c of citations) {
    events.push({ year: c.year, type: "citation", weight: c.weight });
  }
  for (const m of mentions) {
    events.push({ year: m.year, type: "mention", weight: m.weight });
  }
  events.sort((a, b) => a.year - b.year);

  const currentYear = new Date().getUTCFullYear();

  const evalYearSet = new Set<number>();
  if (pubyear !== null) evalYearSet.add(pubyear);
  for (const e of events) evalYearSet.add(e.year);

  let evalYears: number[];
  if (evalYearSet.size === 0) {
    evalYears = [currentYear];
  } else if (pubyear !== null) {
    const rest = [...evalYearSet]
      .filter((y) => y !== pubyear)
      .sort((a, b) => a - b);
    evalYears = [pubyear, ...rest];
  } else {
    evalYears = [...evalYearSet].sort((a, b) => a - b);
  }

  const results: { year: number; score: number }[] = [];
  let ciw = 0.0;
  let miw = 0.0;
  let eventIdx = 0;

  for (const yr of evalYears) {
    while (eventIdx < events.length && events[eventIdx].year <= yr) {
      const e = events[eventIdx];
      if (e.type === "citation") ciw += e.weight;
      else miw += e.weight;
      eventIdx++;
    }
    results.push({
      year: yr,
      score: datasetIndexSingle(Fi, ciw, miw, FT, CTw, MTw),
    });
  }

  return results;
}

async function claimNextJob(): Promise<number | null> {
  const rows = await prisma.$queryRaw<{ datasetId: number }[]>`
    DELETE FROM "DIndexJob"
    WHERE "datasetId" = (
      SELECT "datasetId" FROM "DIndexJob"
      ORDER BY "created" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "datasetId"
  `;

  return rows.length > 0 ? Number(rows[0].datasetId) : null;
}

interface DatasetResult {
  latestScore: number;
  hasFujiScore: boolean;
}

// Keeps the log line short for datasets with many event years
const MAX_YEARS_PRINTED = 10;

const sumWeights = (events: { weight: number }[]) =>
  events.reduce((sum, e) => sum + e.weight, 0);

export async function processDataset(
  datasetId: number,
): Promise<DatasetResult | null> {
  const started = Date.now();
  const dataset = await prisma.dataset.findUnique({
    where: { id: datasetId },
    select: {
      publishedAt: true,
      fujiScore: { select: { score: true } },
      citations: { select: { citedDate: true, citationWeight: true } },
      mentions: { select: { mentionedDate: true, mentionWeight: true } },
      normalizationFactor: { select: { ft: true, ctw: true, mtw: true } },
      automatedUserDatasets: { select: { automatedUserId: true } },
      automatedOrganizationDatasets: {
        select: { automatedOrganizationId: true },
      },
    },
  });

  if (!dataset) {
    console.warn(`[${ts()}] Dataset ${datasetId} not found, skipping`);

    return null;
  }

  const Fi = Math.max(0, Math.min(100, dataset.fujiScore?.score ?? 0));
  const pubyear = dataset.publishedAt
    ? dataset.publishedAt.getUTCFullYear()
    : null;

  const normFactor = dataset.normalizationFactor;
  const FT =
    normFactor?.ft != null && normFactor.ft > 0 ? normFactor.ft : FT_DEFAULT;
  const CTw =
    normFactor?.ctw != null && normFactor.ctw > 0
      ? normFactor.ctw
      : CTw_DEFAULT;
  const MTw =
    normFactor?.mtw != null && normFactor.mtw > 0
      ? normFactor.mtw
      : MTw_DEFAULT;

  const currentYear = new Date().getUTCFullYear();

  const citations = dataset.citations.map((c) => ({
    year: c.citedDate ? c.citedDate.getUTCFullYear() : currentYear,
    weight: c.citationWeight,
  }));

  const mentions = dataset.mentions.map((m) => ({
    year: m.mentionedDate ? m.mentionedDate.getUTCFullYear() : currentYear,
    weight: m.mentionWeight,
  }));

  const series = computeDIndexTimeSeries(
    Fi,
    citations,
    mentions,
    pubyear,
    FT,
    CTw,
    MTw,
  );

  // order by year asc, then delete existing and insert new
  series.sort((a, b) => a.year - b.year);

  const hasFujiScore = dataset.fujiScore?.score != null;
  const usesDefaults = [
    normFactor?.ft != null && normFactor.ft > 0 ? null : "FT",
    normFactor?.ctw != null && normFactor.ctw > 0 ? null : "CTw",
    normFactor?.mtw != null && normFactor.mtw > 0 ? null : "MTw",
  ].filter(Boolean);
  console.log(
    `[${ts()}] Dataset ${datasetId} inputs: FUJI ${hasFujiScore ? Fi.toFixed(2) : "none (0)"} | published ${pubyear ?? "unknown"} | ${citations.length} citations (weight ${sumWeights(citations).toFixed(2)}) | ${mentions.length} mentions (weight ${sumWeights(mentions).toFixed(2)}) | FT ${FT} CTw ${CTw} MTw ${MTw}${usesDefaults.length > 0 ? ` (default ${usesDefaults.join(", ")})` : ""}`,
  );

  const shown = series.slice(-MAX_YEARS_PRINTED);
  const hiddenCount = series.length - shown.length;
  const latestScore = series.length > 0 ? series[series.length - 1].score : 0;
  console.log(
    `[${ts()}] Dataset ${datasetId} d-index: ${hiddenCount > 0 ? `(${hiddenCount} earlier years) ` : ""}${shown.map(({ year, score }) => `${year}: ${score.toFixed(4)}`).join(", ")} -> latest ${latestScore.toFixed(4)}`,
  );

  const automatedUserIds = dataset.automatedUserDatasets.map(
    (r) => r.automatedUserId,
  );
  const automatedOrgIds = dataset.automatedOrganizationDatasets.map(
    (r) => r.automatedOrganizationId,
  );

  await prisma.$transaction(
    [
      prisma.dIndex.deleteMany({ where: { datasetId } }),
      prisma.dIndex.createMany({
        data: series.map(({ year, score }) => ({ datasetId, score, year })),
      }),
    ],
    { timeout: 60000 },
  );

  console.log(
    `[${ts()}] Updated d-index for dataset ${datasetId} with ${series.length} entries`,
  );

  if (automatedUserIds.length > 0) {
    await prisma.automatedUserSIndexJob.createMany({
      data: automatedUserIds.map((id) => ({ automatedUserId: id })),
      skipDuplicates: true,
    });
  }

  if (automatedOrgIds.length > 0) {
    await prisma.automatedOrganizationSIndexJob.createMany({
      data: automatedOrgIds.map((id) => ({
        automatedOrganizationId: id,
      })),
      skipDuplicates: true,
    });
  }

  console.log(
    `[${ts()}] Queued s-index jobs for ${automatedUserIds.length} automated users and ${automatedOrgIds.length} automated organizations`,
  );

  console.log(
    `[${ts()}] Finished processing dataset ${datasetId} in ${formatSeconds(Date.now() - started)}`,
  );

  return { latestScore, hasFujiScore };
}

async function main() {
  const total = await prisma.dIndexJob.count();
  console.log(
    `[${ts()}] Starting d-index calculation... ${total.toLocaleString()} jobs`,
  );

  if (total === 0) {
    console.log(`[${ts()}] No jobs to process.`);
    await notifyRunResult(JOB_NAME, {
      total,
      processed: 0,
      failed: 0,
      elapsedSeconds: 0,
    });

    return;
  }

  let processed = 0;
  let failed = 0;
  const failedIds: number[] = [];
  const startTime = Date.now();
  // Latest-year d-index of each dataset this run updated
  const latestScores: number[] = [];
  let notFound = 0;
  let withoutFuji = 0;

  // Claiming a job deletes its row, so the job count is exactly what is left.
  // Between re-counts, remaining = last count minus what this run has claimed since.
  let remainingAtCount = total;
  let countedAt = Date.now();
  let claimedSinceCount = 0;
  let consecutiveClaimFailures = 0;

  // Since the last Discord checkpoint
  let batchStartedAt = startTime;
  let batchFailed = 0;

  while (true) {
    if (Date.now() - countedAt >= QUEUE_REFRESH_INTERVAL_MS) {
      countedAt = Date.now();
      try {
        remainingAtCount = await prisma.dIndexJob.count();
        claimedSinceCount = 0;
        console.log(
          `[${ts()}] Queue re-counted: ${remainingAtCount.toLocaleString()} jobs left`,
        );
      } catch (error) {
        console.warn(`[${ts()}] Could not re-count d-index queue:`, error);
      }
    }

    let datasetId: number | null;
    try {
      datasetId = await claimNextJob();
    } catch (error) {
      consecutiveClaimFailures++;
      console.error(
        `[${ts()}] Claim failed (${consecutiveClaimFailures}/${MAX_CONSECUTIVE_CLAIM_FAILURES}):`,
        error,
      );

      if (consecutiveClaimFailures >= MAX_CONSECUTIVE_CLAIM_FAILURES) {
        throw new Error(
          `Aborting after ${consecutiveClaimFailures} consecutive claim failures`,
          { cause: error },
        );
      }

      await new Promise((resolve) =>
        setTimeout(resolve, CLAIM_RETRY_DELAY_MS * consecutiveClaimFailures),
      );
      continue;
    }
    consecutiveClaimFailures = 0;
    if (datasetId === null) break;
    claimedSinceCount++;

    const jobStarted = Date.now();
    try {
      const result = await processDataset(datasetId);
      processed++;
      if (result === null) {
        notFound++;
      } else {
        latestScores.push(result.latestScore);
        if (!result.hasFujiScore) withoutFuji++;
      }
    } catch (error) {
      failed++;
      batchFailed++;
      failedIds.push(datasetId);
      console.error(
        `[${ts()}] Failed dataset ${datasetId} after ${formatSeconds(Date.now() - jobStarted)}:`,
        error,
      );
    }

    const done = processed + failed;
    const elapsedMs = Date.now() - startTime;
    const remaining = Math.max(0, remainingAtCount - claimedSinceCount);
    const pct = ((done / (done + remaining)) * 100).toFixed(1);
    const msPerJob = elapsedMs / done;
    const perHour = Math.round(3_600_000 / msPerJob);
    const eta = formatDuration(remaining * msPerJob);
    console.log(
      `[${ts()}] [${pct}%] ${done.toLocaleString()}/${(done + remaining).toLocaleString()} | elapsed ${formatDuration(elapsedMs)} | ${remaining.toLocaleString()} left | ETA ${eta} (${perHour.toLocaleString()}/h)`,
    );

    if (done % PROGRESS_REPORT_EVERY === 0) {
      await notifyRunProgress(
        JOB_NAME,
        `${done.toLocaleString()} datasets done`,
        {
          "This batch": `${PROGRESS_REPORT_EVERY.toLocaleString()} in ${formatDuration(Date.now() - batchStartedAt)}`,
          "Batch failed": batchFailed,
          "Run failed": failed,
          "Run elapsed": formatDuration(elapsedMs),
          ETA: `${eta} (~${remaining.toLocaleString()} left at ${perHour.toLocaleString()}/h)`,
        },
      );
      batchStartedAt = Date.now();
      batchFailed = 0;
    }
  }

  const elapsedSeconds = (Date.now() - startTime) / 1000;
  console.log(
    `[${ts()}] Done. ${processed} processed, ${failed} failed in ${formatDuration(elapsedSeconds * 1000)} (${elapsedSeconds.toFixed(1)}s)`,
  );

  if (latestScores.length > 0) {
    const sorted = [...latestScores].sort((a, b) => a - b);
    const mean = sorted.reduce((sum, x) => sum + x, 0) / sorted.length;
    const median = sorted[Math.floor(sorted.length / 2)];
    console.log(
      `[${ts()}] Latest d-index over ${sorted.length.toLocaleString()} datasets: min ${sorted[0].toFixed(4)} | median ${median.toFixed(4)} | mean ${mean.toFixed(4)} | max ${sorted[sorted.length - 1].toFixed(4)}`,
    );
  }
  console.log(
    `[${ts()}] ${withoutFuji.toLocaleString()} datasets had no FUJI score, ${notFound.toLocaleString()} were not found`,
  );
  if (failedIds.length > 0) {
    console.log(`[${ts()}] Failed dataset ids: ${failedIds.join(", ")}`);
  }

  await notifyRunResult(JOB_NAME, {
    total,
    processed,
    failed,
    elapsedSeconds,
    failedIds,
  });
}

// Only work through the queue when run directly, not when a script imports
// processDataset (e.g. scripts/custom/nci-gc/update-nci-gc-d-index.ts)
if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .catch(async (err) => {
      console.error("Fatal error:", err);
      await notifyRunFailure(JOB_NAME, err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
