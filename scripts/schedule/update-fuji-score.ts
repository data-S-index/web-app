import {
  notifyRunFailure,
  notifyRunProgress,
  notifyRunResult,
} from "./notify-discord";

// Known FUJI servers, by the label used in logs and in FUJI_SERVER
const FUJI_SERVERS: Record<string, string> = {
  bunny1: "https://mc-mulwihhxbw.bunny.run",
  bunny2: "https://mc-glgu7jhtbj.bunny.run",
};

type FujiServer = { label: string; url: string };

// Servers to spread evaluations across, picked by one of (first set wins):
//   FUJI_SERVER: comma-separated labels from FUJI_SERVERS, e.g. "bunny1"
//   FUJI_URLS:   comma-separated URLs, labelled by hostname
//   FUJI_URL:    a single URL, labelled by hostname
// With none set, every known server is used. Requests alternate between the
// servers that pass the startup health check.
function configuredFujiServers(): FujiServer[] {
  const list = (value: string) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

  const { FUJI_SERVER, FUJI_URLS, FUJI_URL } = process.env;

  if (FUJI_SERVER) {
    return list(FUJI_SERVER).map((label) => {
      const url = FUJI_SERVERS[label];
      if (!url) {
        throw new Error(
          `Unknown FUJI_SERVER "${label}", expected one of: ${Object.keys(FUJI_SERVERS).join(", ")}`,
        );
      }

      return { label, url };
    });
  }

  const urls = FUJI_URLS ? list(FUJI_URLS) : FUJI_URL ? [FUJI_URL.trim()] : [];
  if (urls.length === 0) {
    return Object.entries(FUJI_SERVERS).map(([label, url]) => ({ label, url }));
  }

  return urls.map((raw) => {
    const url = raw.replace(/\/+$/, "");
    const label =
      Object.keys(FUJI_SERVERS).find((key) => FUJI_SERVERS[key] === url) ??
      new URL(url).host;

    return { label, url };
  });
}

const CONFIGURED_FUJI_SERVERS = configuredFujiServers();

if (CONFIGURED_FUJI_SERVERS.length === 0) {
  throw new Error("No FUJI servers configured");
}

const evaluateUrl = (server: FujiServer) =>
  `${server.url}/fuji/api/v1/evaluate`;
const healthUrl = (server: FujiServer) => `${server.url}/fuji/api/v1/`;

// Servers that passed the health check, filled in by waitForFujiServices
let fujiServers: FujiServer[] = [];
let nextServerIndex = 0;

function nextFujiServer(): FujiServer {
  const server = fujiServers[nextServerIndex % fujiServers.length];
  nextServerIndex++;

  return server;
}

const serverLabels = () => fujiServers.map((server) => server.label).join(", ");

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

// Keyed by Dataset.publisherId (the DataCite client/repository id, e.g. "tib.ubp")
const AUTOMATED_HARDCODED_PUBLISHER_ID_SCORES: Record<string, number> = {
  "rpht.nifs": 63.46,
  "ylqb.ybhfwy": 65.38,
  "estdoi.bio": 53.85,
  "ethz.wsllfi": 40.38,
  "doe.pnnl": 42.31,
  "qpcj.ebas": 65.38,
  "doe.lbnl": 44.23,
  "cbg.datasets": 15.38,
  "inist.efe": 53.85,
  "pitt.pqr": 40.38,
  "cern.opendata": 50.0,
  "si.cda": 65.38,
  "kaggle.kaggle": 13.46,
  "datacite.topmed": 44.23,
  "iris.iris": 44.23,
  "tib.ubp": 57.69,
  "wuua.yklooh": 13.46,
  "csiro.repo": 13.46,
  "zbmed.unikoeln": 50.0,
  "inist.ehess": 65.38,
  "inist.esrf": 13.46,
  "dans.dataversenl": 13.46,
  "gesis.gesis": 13.46,
  "unibe.cssl": 42.31,
  "gdcc.jhu": 48.08,
  "inist.cdsp": 50.0,
  "bl.soton": 76.92,
  "buzq.pas": 40.38,
  "inist.dde": 48.08,
  "gdcc.csuc": 48.08,
  "epa.epa": 84.62,
  "dkrz.esgf": 65.38,
  "heliophy.spdf": 13.46,
  "ardcx.curtin": 65.38,
  "aad.repo": 42.31,
  "tib.mpdl": 13.46,
  "hbp.neuroinf": 65.38,
  "fzct.urmel-jp": 50.0,
  "mtakik.respecth": 48.08,
  "zbmed.lernzdb": 84.62,
  "oibk.izccka": 13.46,
  "brown.bdr": 40.38,
  "figshare.asha": 88.46,
  "usnps.usnps": 40.38,
  "crui.uniroma1": 48.08,
  "gesis.sodanet": 40.38,
  "ethz.wsl": 61.54,
  "pitt.tycho": 76.92,
  "uva.libra": 55.77,
  "jfch.ysnboe": 42.31,
  "uniwa.repo": 40.38,
  "psu.datacom": 13.46,
  "tib.zalf": 50.0,
  "tib.ubtum": 46.15,
  "uman.ceos": 40.38,
  "csic.gbif": 13.46,
  "gesis.ahri": 40.38,
  "ethz.e-coll": 51.92,
  "usc.ini": 40.38,
  "delft.ioc": 51.92,
  "tib.apeiron": 44.23,
  "fbtk.dmxfnr": 13.46,
  "delft.vudata": 13.46,
  "middbr.figshare": 88.46,
  "cen.nordicana": 13.46,
  "harvardu.crisis": 13.46,
  "figshare.crick": 96.15,
  "tib.thieme": 13.46,
  "figshare.arts": 84.62,
  "figshare.yorksj": 88.46,
  "nyu.frityn": 13.46,
  "iopan.odis": 96.15,
  "datacite.dcppc": 13.46,
  "mfsz.vknmwy": 88.46,
  "zbmed.biofresh": 13.46,
  "swin.repo1": 40.38,
  "tib.wdcrsat": 63.46,
  "ardcx.uow": 65.38,
  "ivuw.ipbdados": 48.08,
  "tib.ubfr": 44.23,
  "si.emammal": 13.46,
  "sml.tdar": 13.46,
  "subgoe.jna": 13.46,
  "nreu.famosh": 13.46,
  emdb: 42.31,
};

const MANUAL_PUBLISHER_ID_SCORES: Record<string, number> = {
  "sul.openneuro": 42.31,
  "zbmed.dsmz": 61.54,
  "gbif.gbif": 55.77,
  "rdg.prod": 48.08,
  "gbif.col": 57.69,
  "bl.mendeley": 69.23,
  "cern.hepdata": 55.77,
  "jams.rurlqc": 40.38,
  // "dartlib.dandi": 88.46,
};

const HARDCODED_PUBLISHER_ID_SCORES: Record<string, number> = {
  ...AUTOMATED_HARDCODED_PUBLISHER_ID_SCORES,
  ...MANUAL_PUBLISHER_ID_SCORES,
};

const HEALTH_CHECK_INTERVAL_MS = 10_000;
const HEALTH_CHECK_ATTEMPTS = 10;

const MAX_CONSECUTIVE_CLAIM_FAILURES = 5;
const CLAIM_RETRY_DELAY_MS = 5_000;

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
  | { status: "skipped"; datasetId: number; reason: string }
  | {
      status: "pending";
      datasetId: number;
      identifier: string;
      publisherId: string;
    };

async function waitForFujiService(server: FujiServer): Promise<boolean> {
  const name = `${server.label} (${server.url})`;
  console.log(`[${ts()}] Checking FUJI service ${name}...`);

  for (let attempt = 1; attempt <= HEALTH_CHECK_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(healthUrl(server));
      if (res.ok || res.status < 500) {
        console.log(
          `[${ts()}] FUJI service ${name} is ready (attempt ${attempt})`,
        );

        return true;
      }
      console.log(
        `[${ts()}] ${server.label} attempt ${attempt}/${HEALTH_CHECK_ATTEMPTS}: service returned ${res.status}, retrying...`,
      );
    } catch {
      console.log(
        `[${ts()}] ${server.label} attempt ${attempt}/${HEALTH_CHECK_ATTEMPTS}: service unreachable, retrying...`,
      );
    }

    if (attempt < HEALTH_CHECK_ATTEMPTS) {
      await new Promise((resolve) =>
        setTimeout(resolve, HEALTH_CHECK_INTERVAL_MS),
      );
    }
  }

  console.warn(
    `[${ts()}] FUJI service ${name} did not become ready after ${HEALTH_CHECK_ATTEMPTS} attempts`,
  );

  return false;
}

// Checks every server at once and keeps the ready ones. Fails only if none are.
async function waitForFujiServices(): Promise<void> {
  const ready = await Promise.all(
    CONFIGURED_FUJI_SERVERS.map(waitForFujiService),
  );
  fujiServers = CONFIGURED_FUJI_SERVERS.filter((_, i) => ready[i]);

  if (fujiServers.length === 0) {
    throw new Error("No FUJI service became ready");
  }

  console.log(
    fujiServers.length === 1
      ? `[${ts()}] Using FUJI server ${serverLabels()}`
      : `[${ts()}] Alternating between FUJI servers: ${serverLabels()}`,
  );
}

async function claimNextJob(): Promise<ClaimResponse> {
  const response = await fetch(FUJI_JOB_CLAIM_URL, {
    method: "POST",
    headers: { "x-fuji-job-secret": FUJI_JOB_SECRET },
  });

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
      throw new Error(`Job status request failed with status ${response.status}`);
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

  const server = nextFujiServer();
  console.log(
    `[${ts()}] Scoring dataset ${datasetId} (${identifier}) (${publisherId}) on ${server.label}...`,
  );
  const response = await fetch(evaluateUrl(server), {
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
      `FUJI on ${server.label} returned ${response.status} for dataset ${datasetId}`,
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
    `[${ts()}] Scored dataset ${datasetId} (${identifier}) (${publisherId}): ${score.toFixed(2)} [${server.label}] in ${formatSeconds(Date.now() - started)}`,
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

async function main() {
  await waitForFujiServices();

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
        "FUJI server": serverLabels(),
        ETA: eta,
      },
      report
        ? `Organic score distribution for this batch:\n${report}`
        : undefined,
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
      details: distributionReport
        ? `Organic score distribution by publisher:\n${distributionReport}`
        : undefined,
    });
  }
}

main().catch(async (err) => {
  console.error(`[${ts()}] Fatal error:`, err);
  await notifyRunFailure(JOB_NAME, err);
  process.exit(1);
});
