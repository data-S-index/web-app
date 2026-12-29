import { HARDCODED_PUBLISHER_ID_SCORES } from "./hardcoded-fuji-scores";
import {
  notifyRunFailure,
  notifyRunProgress,
  notifyRunResult,
} from "./notify-discord";

// FUJI scoring server. Set FUJI_URL to use a different one.
const FUJI_URL = (
  process.env.FUJI_URL?.trim() || "https://mc-ax07vic1rc.bunny.run"
).replace(/\/+$/, "");
const FUJI_EVALUATE_URL = `${FUJI_URL}/fuji/api/v1/evaluate`;
const FUJI_HEALTH_URL = `${FUJI_URL}/fuji/api/v1/`;

const FUJI_USERNAME = "marvel";
const FUJI_PASSWORD = "wonderwoman";
const FUJI_AUTH = `Basic ${Buffer.from(`${FUJI_USERNAME}:${FUJI_PASSWORD}`).toString("base64")}`;

const API_BASE_URL = "https://scholardata.io";
const FUJI_JOB_CLAIM_URL = `${API_BASE_URL}/api/fuji-job/claim`;
const FUJI_JOB_SUBMIT_URL = `${API_BASE_URL}/api/fuji-job/submit`;
const JOB_STATUS_URL = `${API_BASE_URL}/api/job-status`;

const { FUJI_JOB_SECRET } = process.env;

const JOB_NAME =
  process.env.JOB_NAME ?? process.env.GITHUB_WORKFLOW ?? "Update FUJI scores";

if (!FUJI_JOB_SECRET) {
  throw new Error("FUJI_JOB_SECRET environment variable is required");
}

const HEALTH_CHECK_INTERVAL_MS = 10_000;
const HEALTH_CHECK_ATTEMPTS = 10;

const MAX_CONSECUTIVE_CLAIM_FAILURES = 5;
const CLAIM_RETRY_DELAY_MS = 5_000;
// Wait when the site says every queued DOI prefix is cooling down but not for how long
const DEFAULT_COOLDOWN_WAIT_MS = 5_000;

// In GitHub Actions, stop claiming before the workflow's 120 minute timeout, which would
// kill the run before it sends its summary and drop the dataset it had claimed.
// Local runs keep going until the queue is empty.
const RUN_DEADLINE = process.env.GITHUB_ACTIONS
  ? Date.now() + 110 * 60 * 1000
  : Infinity;

// Post a checkpoint to Discord each time this many more datasets are scored
const PROGRESS_REPORT_EVERY = Number(
  process.env.FUJI_PROGRESS_REPORT_EVERY ?? 10_000,
);

// A publisher needs at least this many datasets, all with the same score, before Discord
// suggests hardcoding it
const MIN_DATASETS_TO_HARDCODE = 20;

// New datasets keep getting queued, so re-read the queue size this often for the ETA
const QUEUE_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

const ts = () => new Date().toISOString();

// Time for a single dataset, e.g. "12.4s"
const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;

  return `${minutes}m`;
}

interface FujiEvaluateResponse {
  summary: {
    score_percent: {
      FAIR: number;
    };
  };
  end_timestamp: string;
  metric_version: string;
  software_version: string;
}

interface SubmitPayload {
  datasetId: number;
  score: number;
  evaluationDate?: string;
  metricVersion: string;
  softwareVersion: string;
}

type ClaimResponse =
  | { status: "empty" }
  | { status: "cooldown"; retryAfterMs: number }
  | { status: "skipped"; datasetId: number; reason: string }
  | {
      status: "pending";
      datasetId: number;
      identifier: string;
      publisherId: string;
    };

async function waitForFujiService(): Promise<void> {
  console.log(`[${ts()}] Checking FUJI service ${FUJI_URL}...`);

  for (let attempt = 1; attempt <= HEALTH_CHECK_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(FUJI_HEALTH_URL);
      if (res.ok || res.status < 500) {
        console.log(`[${ts()}] FUJI service is ready (attempt ${attempt})`);

        return;
      }
      console.log(
        `[${ts()}] Attempt ${attempt}/${HEALTH_CHECK_ATTEMPTS}: service returned ${res.status}, retrying...`,
      );
    } catch {
      console.log(
        `[${ts()}] Attempt ${attempt}/${HEALTH_CHECK_ATTEMPTS}: service unreachable, retrying...`,
      );
    }

    if (attempt < HEALTH_CHECK_ATTEMPTS) {
      await new Promise((resolve) =>
        setTimeout(resolve, HEALTH_CHECK_INTERVAL_MS),
      );
    }
  }

  throw new Error(
    `FUJI service ${FUJI_URL} did not become ready after ${HEALTH_CHECK_ATTEMPTS} attempts`,
  );
}

async function claimNextJob(): Promise<ClaimResponse> {
  const response = await fetch(FUJI_JOB_CLAIM_URL, {
    method: "POST",
    headers: { "x-fuji-job-secret": FUJI_JOB_SECRET },
  });

  // Every queued DOI prefix was claimed moments ago
  if (response.status === 429) {
    const seconds = Number(response.headers.get("retry-after"));

    return {
      status: "cooldown",
      retryAfterMs: seconds > 0 ? seconds * 1000 : DEFAULT_COOLDOWN_WAIT_MS,
    };
  }

  if (!response.ok) {
    throw new Error(`Claim request failed with status ${response.status}`);
  }

  return (await response.json()) as ClaimResponse;
}

// Pending FUJI jobs, from the public job-status endpoint (cached there for up to 5 minutes).
// Returns null if it can't be read, so the run carries on without an ETA.
async function fetchQueueSize(): Promise<number | null> {
  try {
    const response = await fetch(JOB_STATUS_URL, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(
        `Job status request failed with status ${response.status}`,
      );
    }
    const data = (await response.json()) as {
      queues?: { fuji?: { pending?: number } };
    };
    const pending = data.queues?.fuji?.pending;

    return typeof pending === "number" ? pending : null;
  } catch (error) {
    console.warn(`[${ts()}] Could not read FUJI queue size:`, error);

    return null;
  }
}

async function submitResult(payload: SubmitPayload): Promise<void> {
  const response = await fetch(FUJI_JOB_SUBMIT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-fuji-job-secret": FUJI_JOB_SECRET,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      `Submit request failed with status ${response.status} for dataset ${payload.datasetId}`,
    );
  }
}

async function evaluateDataset(
  datasetId: number,
  identifier: string,
  publisherId: string,
): Promise<{ source: "hardcoded" | "organic"; score: number }> {
  const started = Date.now();

  if (publisherId in HARDCODED_PUBLISHER_ID_SCORES) {
    const score = HARDCODED_PUBLISHER_ID_SCORES[publisherId];

    await submitResult({
      datasetId,
      score,
      metricVersion: "estimated",
      softwareVersion: "extrapolated",
    });

    console.log(
      `[${ts()}] Scored dataset ${datasetId} (${identifier}): ${score.toFixed(2)} [hardcoded for publisher ${publisherId}] in ${formatSeconds(Date.now() - started)}`,
    );

    return { source: "hardcoded", score };
  }

  console.log(
    `[${ts()}] Scoring dataset ${datasetId} (${identifier}) (${publisherId})...`,
  );
  const response = await fetch(FUJI_EVALUATE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: FUJI_AUTH },
    body: JSON.stringify({
      object_identifier: identifier,
      test_debug: true,
      use_datacite: true,
      use_github: false,
      metric_version: "metrics_v0.8",
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    throw new Error(
      `FUJI returned ${response.status} for dataset ${datasetId}`,
    );
  }

  const data = (await response.json()) as FujiEvaluateResponse;

  const score = data?.summary?.score_percent?.FAIR;
  if (score === undefined || score === null) {
    throw new Error(`No FAIR score in FUJI response for dataset ${datasetId}`);
  }

  const parsedScore = parseFloat(String(score));

  await submitResult({
    datasetId,
    score: parsedScore,
    evaluationDate: data.end_timestamp,
    metricVersion: data.metric_version ?? "metrics_v0.8",
    // softwareVersion: "extrapolation_test",
    softwareVersion: data.software_version ?? "unknown",
  });

  console.log(
    `[${ts()}] Scored dataset ${datasetId} (${identifier}) (${publisherId}): ${score.toFixed(2)} in ${formatSeconds(Date.now() - started)}`,
  );

  return { source: "organic", score: parsedScore };
}

// publisherId -> (score -> dataset count) for every dataset scored in this run
type ScoreDistribution = Map<string, Map<string, number>>;

function recordScore(
  distribution: ScoreDistribution,
  publisherId: string,
  score: number,
): void {
  let counts = distribution.get(publisherId);
  if (!counts) {
    counts = new Map();
    distribution.set(publisherId, counts);
  }
  const key = score.toFixed(2);
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function formatScoreDistribution(distribution: ScoreDistribution): string {
  return [...distribution.entries()]
    .map(([publisherId, counts]) => {
      const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
      const parts = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || Number(b[0]) - Number(a[0]))
        .map(
          ([score, n]) => `${score}: ${((n / total) * 100).toFixed(1)}% (${n})`,
        );

      return { publisherId, total, line: parts.join(", ") };
    })
    .sort((a, b) => b.total - a.total)
    .map(
      ({ publisherId, total, line }) => `${publisherId} [n=${total}] ${line}`,
    )
    .join("\n");
}

// Publishers where every dataset scored the same, as lines to paste into
// hardcoded-fuji-scores.ts
function formatHardcodeCandidates(
  distribution: ScoreDistribution,
): string | undefined {
  const lines = [...distribution.entries()]
    .filter(([, counts]) => counts.size === 1)
    .map(([publisherId, counts]) => {
      const [[score, total]] = [...counts.entries()];

      return { publisherId, score, total };
    })
    .filter(({ total }) => total >= MIN_DATASETS_TO_HARDCODE)
    .sort((a, b) => b.total - a.total)
    .map(
      ({ publisherId, score, total }) =>
        `"${publisherId}": ${score}, // n=${total}`,
    );

  return lines.length > 0
    ? `Publishers to hardcode (same score for all ${MIN_DATASETS_TO_HARDCODE}+ datasets this run):\n${lines.join("\n")}`
    : undefined;
}

async function main() {
  await waitForFujiService();

  console.log(`[${ts()}] Starting FUJI score calculation...`);

  let processed = 0;
  let failed = 0;
  let hardcoded = 0;
  let organic = 0;
  let consecutiveClaimFailures = 0;
  // Every publisher id this worker claimed a dataset for, including ones that failed
  const seenPublisherIds = new Set<string>();
  const scoreDistribution: ScoreDistribution = new Map();
  const startTime = Date.now();

  // Since the last Discord checkpoint
  let batch = {
    distribution: new Map() as ScoreDistribution,
    hardcoded: 0,
    organic: 0,
    failed: 0,
    startedAt: startTime,
  };

  // Remaining queue at this worker's own rate since the run started
  const estimateEta = (): string => {
    const done = processed + failed;
    if (queueSize === null || done === 0) return "Unknown";
    const remaining = Math.max(0, queueSize - claimedSinceQueueRead);
    const msPerJob = (Date.now() - startTime) / done;

    return `${formatDuration(remaining * msPerJob)} (~${remaining.toLocaleString()} left at ${Math.round(3_600_000 / msPerJob).toLocaleString()}/h)`;
  };

  const postCheckpoint = async () => {
    const scored = hardcoded + organic;
    const eta = estimateEta();
    const report = formatScoreDistribution(batch.distribution);
    const title = `${scored.toLocaleString()} datasets scored`;
    console.log(
      `[${ts()}] Checkpoint: ${title} | ETA ${eta}${report ? `\nOrganic score distribution for this batch:\n${report}` : ""}`,
    );

    await notifyRunProgress(
      JOB_NAME,
      title,
      {
        "This batch": `${(batch.hardcoded + batch.organic).toLocaleString()} in ${formatDuration(Date.now() - batch.startedAt)}`,
        "Batch hardcoded": batch.hardcoded,
        "Batch organic": batch.organic,
        "Batch failed": batch.failed,
        "Run failed": failed,
        "Run elapsed": formatDuration(Date.now() - startTime),
        ETA: eta,
      },
      // Whole run, not just this batch, so small publishers can reach the minimum and
      // publishers with a different score in an earlier batch are left out
      formatHardcodeCandidates(scoreDistribution),
    );

    batch = {
      distribution: new Map(),
      hardcoded: 0,
      organic: 0,
      failed: 0,
      startedAt: Date.now(),
    };
  };

  // Remaining jobs = last queue size read minus what this run has claimed since then
  let queueSize = await fetchQueueSize();
  let queueSizeReadAt = Date.now();
  let claimedSinceQueueRead = 0;
  if (queueSize !== null) {
    console.log(
      `[${ts()}] ${queueSize.toLocaleString()} datasets queued for scoring`,
    );
  }

  while (true) {
    if (Date.now() - queueSizeReadAt >= QUEUE_REFRESH_INTERVAL_MS) {
      queueSizeReadAt = Date.now();
      const refreshed = await fetchQueueSize();
      if (refreshed !== null) {
        queueSize = refreshed;
        claimedSinceQueueRead = 0;
        console.log(
          `[${ts()}] Queue size refreshed: ${refreshed.toLocaleString()} datasets queued`,
        );
      }
    }

    if (Date.now() >= RUN_DEADLINE) {
      console.log(`[${ts()}] Time budget used, stopping with jobs left`);
      break;
    }

    let job: ClaimResponse;
    try {
      job = await claimNextJob();
    } catch (error) {
      consecutiveClaimFailures++;
      console.error(
        `[${ts()}] Claim request failed (${consecutiveClaimFailures}/${MAX_CONSECUTIVE_CLAIM_FAILURES}):`,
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
    if (job.status === "empty") break;
    if (job.status === "cooldown") {
      const { retryAfterMs } = job;
      console.log(
        `[${ts()}] All queued prefixes are cooling down, waiting ${formatSeconds(retryAfterMs)}`,
      );
      await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
      continue;
    }
    claimedSinceQueueRead++;

    const jobStarted = Date.now();
    try {
      switch (job.status) {
        case "skipped":
          console.warn(
            `[${ts()}] Dataset ${job.datasetId} skipped: ${job.reason}`,
          );
          break;
        case "pending": {
          seenPublisherIds.add(job.publisherId);
          const { source, score } = await evaluateDataset(
            job.datasetId,
            job.identifier,
            job.publisherId,
          );
          if (source === "hardcoded") {
            hardcoded++;
            batch.hardcoded++;
          } else {
            organic++;
            batch.organic++;
            // Hardcoded repos always get one fixed score, so only organic ones are worth reporting
            recordScore(scoreDistribution, job.publisherId, score);
            recordScore(batch.distribution, job.publisherId, score);
          }
          if ((hardcoded + organic) % PROGRESS_REPORT_EVERY === 0) {
            await postCheckpoint();
          }
          break;
        }
      }
      processed++;
    } catch (error) {
      failed++;
      batch.failed++;
      console.error(
        `[${ts()}] Failed dataset ${job.datasetId} after ${formatSeconds(Date.now() - jobStarted)}:`,
        error,
      );
    }

    const done = processed + failed;
    const elapsedMs = Date.now() - startTime;
    let progress = `[${ts()}] Processed ${done.toLocaleString()} jobs | elapsed ${formatDuration(elapsedMs)}`;
    if (queueSize !== null) {
      const remaining = Math.max(0, queueSize - claimedSinceQueueRead);
      const msPerJob = elapsedMs / done;
      const perHour = Math.round(3_600_000 / msPerJob);
      progress += ` | ~${remaining.toLocaleString()} left | ETA ${formatDuration(remaining * msPerJob)} (${perHour.toLocaleString()}/h)`;
    }
    console.log(progress);
  }

  const elapsedSeconds = (Date.now() - startTime) / 1000;
  console.log(
    `[${ts()}] Done. ${processed} processed (${hardcoded} hardcoded, ${organic} organic), ${failed} failed in ${elapsedSeconds.toFixed(1)}s`,
  );

  const publisherIds = [...seenPublisherIds].sort();
  const distributionReport = formatScoreDistribution(scoreDistribution);
  console.log(
    `[${ts()}] Publisher ids seen (${publisherIds.length}): ${publisherIds.join(", ") || "none"}`,
  );
  if (distributionReport) {
    console.log(
      `[${ts()}] Organic score distribution by publisher:\n${distributionReport}`,
    );
  }

  // Skip empty runs so a drained queue does not post to the channel
  if (processed + failed > 0) {
    await notifyRunResult(JOB_NAME, {
      total: processed + failed,
      processed,
      failed,
      elapsedSeconds,
      extraFields: {
        Hardcoded: hardcoded,
        Organic: organic,
        Publishers: publisherIds.length,
      },
      details: formatHardcodeCandidates(scoreDistribution),
    });
  }
}

main().catch(async (err) => {
  console.error(`[${ts()}] Fatal error:`, err);
  await notifyRunFailure(JOB_NAME, err);
  process.exit(1);
});
