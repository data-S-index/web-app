/**
 * One-time pass over the FUJI backlog that scores only datasets whose publisher
 * has a hardcoded score. Everything else is skipped, and FUJI is never called.
 *
 *   pnpm scripts:fuji:hardcoded
 *
 * Uses the same claim and submit endpoints as scripts/schedule/update-fuji-score.ts,
 * but claims jobs in batches.
 * Claiming a job deletes it from the queue, so skipped datasets leave the queue
 * too. Their ids, and those that could not be submitted, are saved to
 * logs/fuji-unscored-<time>.txt. The daily seed re-queues datasets that have no
 * score (up to 1,000,000 a day). To put them all back at once, run in psql:
 *
 *   CREATE TEMP TABLE unscored (id int);
 *   \copy unscored FROM 'logs/fuji-unscored-<time>.txt'
 *   INSERT INTO "FujiJob" ("datasetId")
 *     SELECT DISTINCT u.id FROM unscored u JOIN "Dataset" d ON d.id = u.id
 *     ON CONFLICT DO NOTHING;
 *
 * Do that only once the run is over, or it will claim them again.
 *
 * The run ends when the queue is empty, or when it is handed a dataset it already
 * skipped: jobs are claimed oldest first, so the rest were re-queued during the
 * run. Ctrl-C finishes the current batch and then stops.
 *
 * Environment:
 *   FUJI_JOB_SECRET   Secret for the claim and submit endpoints (required)
 *   FUJI_BATCH_SIZE   Jobs per claim, up to 1000 (default: 1000)
 *   FUJI_CONCURRENCY  Scores submitted at once (default: 5)
 *   FUJI_API_URL      Site to use (default: https://scholardata.io)
 */
import * as fs from "fs";
import * as path from "path";
import { HARDCODED_PUBLISHER_ID_SCORES } from "../schedule/hardcoded-fuji-scores";

const API_BASE_URL = (
  process.env.FUJI_API_URL ?? "https://scholardata.io"
).replace(/\/+$/, "");
const BATCH_SIZE = Number(process.env.FUJI_BATCH_SIZE ?? 1000);
const CONCURRENCY = Number(process.env.FUJI_CONCURRENCY ?? 5);
const ATTEMPTS = 5;
const RETRY_DELAY_MS = 2_000;
const REQUEST_TIMEOUT_MS = 120_000;
const LOG_INTERVAL_MS = 10_000;

const { FUJI_JOB_SECRET } = process.env;
if (!FUJI_JOB_SECRET) {
  throw new Error("FUJI_JOB_SECRET environment variable is required");
}
if (!Number.isInteger(BATCH_SIZE) || BATCH_SIZE < 1 || BATCH_SIZE > 1000) {
  throw new Error("FUJI_BATCH_SIZE must be an integer from 1 to 1000");
}
if (!Number.isInteger(CONCURRENCY) || CONCURRENCY < 1) {
  throw new Error("FUJI_CONCURRENCY must be a positive integer");
}

type PendingJob = {
  status: "pending";
  datasetId: number;
  identifier: string;
  publisherId: string;
};
type Job =
  PendingJob | { status: "skipped"; datasetId: number; reason: string };

const ts = () => new Date().toISOString();

const post = async (endpoint: string, body?: unknown): Promise<unknown> => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${API_BASE_URL}/api/fuji-job/${endpoint}`, {
        method: "POST",
        headers: {
          "x-fuji-job-secret": FUJI_JOB_SECRET,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`${endpoint} returned ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      if (attempt >= ATTEMPTS) throw error;
      console.warn(
        `[${ts()}] ${endpoint} failed (${attempt}/${ATTEMPTS}), retrying:`,
        error,
      );
      await new Promise((resolve) =>
        setTimeout(resolve, RETRY_DELAY_MS * attempt),
      );
    }
  }
};

const unscoredFile = path.resolve(
  "logs",
  `fuji-unscored-${ts().replace(/[:.]/g, "-")}.txt`,
);
fs.mkdirSync(path.dirname(unscoredFile), { recursive: true });
fs.writeFileSync(unscoredFile, "");

const saveUnscored = (datasetIds: number[]) =>
  fs.appendFileSync(unscoredFile, datasetIds.map((id) => `${id}\n`).join(""));

const skippedIds = new Set<number>();
const scoredByPublisher = new Map<string, number>();
const startTime = Date.now();
let scored = 0;
let missing = 0;
let failed = 0;
let stopping = false;

const logProgress = () => {
  const claimed = scored + skippedIds.size + missing + failed;
  const perHour = Math.round(
    (claimed / Math.max(1, Date.now() - startTime)) * 3_600_000,
  );
  console.log(
    `[${ts()}] Claimed ${claimed.toLocaleString()} (${perHour.toLocaleString()}/h): ${scored.toLocaleString()} scored, ${skippedIds.size.toLocaleString()} skipped, ${missing} not found, ${failed} failed`,
  );
};

const claimJobs = async (): Promise<Job[]> => {
  const response = (await post("claim", { count: BATCH_SIZE })) as
    { jobs: Job[] } | { status: "empty" } | Job;

  // A site without batch claims ignores the count and returns a single job,
  // which is already off the queue and must still be handled
  if ("jobs" in response) return response.jobs;

  return response.status === "empty" ? [] : [response];
};

const submitScore = async ({ datasetId, publisherId }: PendingJob) => {
  try {
    await post("submit", {
      datasetId,
      score: HARDCODED_PUBLISHER_ID_SCORES[publisherId],
      metricVersion: "estimated",
      softwareVersion: "extrapolated",
    });
    scored++;
    scoredByPublisher.set(
      publisherId,
      (scoredByPublisher.get(publisherId) ?? 0) + 1,
    );
  } catch (error) {
    failed++;
    saveUnscored([datasetId]);
    console.error(`[${ts()}] Dataset ${datasetId} not submitted:`, error);
  }
};

const processBatch = async (jobs: Job[]) => {
  const toScore: PendingJob[] = [];
  const toSkip: number[] = [];

  for (const job of jobs) {
    if (job.status === "skipped") {
      missing++;
    } else if (job.publisherId in HARDCODED_PUBLISHER_ID_SCORES) {
      toScore.push(job);
    } else if (skippedIds.has(job.datasetId)) {
      // Its id is already saved. Finish this batch, since it is off the queue.
      if (!stopping) {
        console.log(
          `[${ts()}] Dataset ${job.datasetId} was already skipped, so the backlog is done`,
        );
      }
      stopping = true;
    } else {
      toSkip.push(job.datasetId);
    }
  }

  // Before the slower submits, so an interrupted run has them on file
  saveUnscored(toSkip);
  for (const datasetId of toSkip) skippedIds.add(datasetId);

  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < toScore.length) await submitScore(toScore[next++]);
    }),
  );
};

const main = async () => {
  process.once("SIGINT", () => {
    console.log(`[${ts()}] Finishing the current batch, then stopping...`);
    stopping = true;
  });

  console.log(
    `[${ts()}] Scoring hardcoded publishers on ${API_BASE_URL}, ${BATCH_SIZE} jobs per claim, ${CONCURRENCY} submits at once`,
  );
  const progressTimer = setInterval(logProgress, LOG_INTERVAL_MS);

  try {
    while (!stopping) {
      const jobs = await claimJobs();
      if (jobs.length === 0) break;
      await processBatch(jobs);
    }
  } finally {
    clearInterval(progressTimer);
    logProgress();
    for (const [publisherId, count] of [...scoredByPublisher].sort(
      (a, b) => b[1] - a[1],
    )) {
      console.log(`  ${publisherId}: ${count.toLocaleString()}`);
    }
    console.log(`[${ts()}] Unscored dataset ids saved to ${unscoredFile}`);
  }
};

main().catch((error) => {
  console.error(`[${ts()}] Fatal error:`, error);
  process.exit(1);
});
