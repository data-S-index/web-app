/**
 * Score every NCI General Commons study with FUJI, save the results to a file
 * and send them to /api/fuji-job/submit, which stores each score that is higher
 * than the current one and queues a DIndexJob for it.
 *
 *   pnpm tsx scripts/custom/nci-gc/score-nci-gc-datasets.ts
 *
 * Run import-nci-gc-datasets.ts --commit first, so the datasets exist. Their ids
 * are read from the database in DATABASE_URL and checked against the API before
 * anything is scored. FUJI_JOB_SECRET must be set to the API's secret.
 *
 * The regular FUJI worker sends only Dataset.identifier. FUJI can't resolve a
 * bare accession like "phs000720" and scores it 0, so this sends the study URL.
 *
 * Options:
 *   --studies <path>   Studies ndjson (default: the file in ~/Downloads)
 *   --output <path>    Scores ndjson (default: ~/Downloads/nci_gc_fair_scores.ndjson)
 *   --api <url>        Site to send the scores to (default: https://scholardata.io)
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parseArgs } from "util";
import { PrismaClient } from "../../../shared/generated/client";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";

const DOWNLOADS = path.join(os.homedir(), "Downloads");

const { values: args } = parseArgs({
  options: {
    studies: {
      type: "string",
      default: path.join(
        DOWNLOADS,
        "nci_gc_studies_2026-12-18-collapsed-slim.ndjson",
      ),
    },
    output: {
      type: "string",
      default: path.join(DOWNLOADS, "nci_gc_fair_scores.ndjson"),
    },
    api: { type: "string", default: "https://scholardata.io" },
  },
});

// Same servers, login and request as scripts/schedule/update-fuji-score.ts
const FUJI_SERVERS = [
  "https://mc-mulwihhxbw.bunny.run",
  "https://mc-glgu7jhtbj.bunny.run",
];
const FUJI_AUTH = `Basic ${Buffer.from("marvel:wonderwoman").toString("base64")}`;
const ATTEMPTS = 3;
const API_BASE_URL = args.api.replace(/\/+$/, "");
const PRIMARY_IDENTIFIER_TYPE = "phs_accession";

interface Study {
  url: string;
  identifiers: { identifier: string; identifier_type: string }[];
}

interface FujiResponse {
  summary?: { score_percent?: { FAIR?: number } };
  end_timestamp: string;
  metric_version: string;
  software_version: string;
}

const evaluate = async (server: string, url: string) => {
  const response = await fetch(`${server}/fuji/api/v1/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: FUJI_AUTH },
    body: JSON.stringify({
      object_identifier: url,
      test_debug: true,
      use_datacite: true,
      use_github: false,
      metric_version: "metrics_v0.8",
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`FUJI returned ${response.status}`);

  const data = (await response.json()) as FujiResponse;
  const score = data.summary?.score_percent?.FAIR;
  if (typeof score !== "number") throw new Error("No FAIR score in response");

  return {
    score,
    evaluationDate: data.end_timestamp,
    metricVersion: data.metric_version,
    softwareVersion: data.software_version,
  };
};

// Dataset ids by identifier, from the database
const findDatasetIds = async (identifiers: string[]) => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });

  try {
    const datasets = await prisma.dataset.findMany({
      where: {
        identifierType: PRIMARY_IDENTIFIER_TYPE,
        identifier: { in: identifiers },
      },
      select: { id: true, identifier: true },
    });

    return new Map(datasets.map(({ id, identifier }) => [identifier, id]));
  } finally {
    await prisma.$disconnect();
  }
};

// The API could use another database, where the id is a different dataset
const checkDatasetId = async (datasetId: number, identifier: string) => {
  const response = await fetch(`${API_BASE_URL}/api/dataset/${datasetId}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(
      `${API_BASE_URL} returned ${response.status} for dataset ${datasetId} (${identifier})`,
    );
  }

  const dataset = (await response.json()) as {
    identifier?: string;
    identifierType?: string;
  };
  if (
    dataset.identifier !== identifier ||
    dataset.identifierType !== PRIMARY_IDENTIFIER_TYPE
  ) {
    throw new Error(
      `Dataset ${datasetId} is ${identifier} in the database but ${dataset.identifier} on ${API_BASE_URL}`,
    );
  }
};

// Returns the score the API has stored, which is the old one if that is higher
const submit = async (
  datasetId: number,
  result: Awaited<ReturnType<typeof evaluate>>,
  secret: string,
) => {
  const response = await fetch(`${API_BASE_URL}/api/fuji-job/submit`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-fuji-job-secret": secret,
    },
    body: JSON.stringify({ datasetId, ...result }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Submit returned ${response.status}`);

  return ((await response.json()) as { score: number }).score;
};

const main = async () => {
  const { FUJI_JOB_SECRET } = process.env;
  if (!FUJI_JOB_SECRET) throw new Error("FUJI_JOB_SECRET is not set");

  const studies = fs
    .readFileSync(args.studies, "utf-8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const { url, identifiers } = JSON.parse(line) as Study;
      const primary = identifiers.find(
        (item) => item.identifier_type === PRIMARY_IDENTIFIER_TYPE,
      );
      if (!primary) throw new Error(`No ${PRIMARY_IDENTIFIER_TYPE} for ${url}`);

      return { identifier: primary.identifier.toLowerCase(), url };
    });

  const datasetIds = await findDatasetIds(
    studies.map(({ identifier }) => identifier),
  );
  const missing = studies.filter(
    ({ identifier }) => !datasetIds.has(identifier),
  );
  if (missing.length > 0) {
    throw new Error(
      `Not in the database: ${missing.map(({ identifier }) => identifier).join(", ")}. Run import-nci-gc-datasets.ts --commit first.`,
    );
  }
  for (const [identifier, datasetId] of datasetIds) {
    await checkDatasetId(datasetId, identifier);
  }
  console.log(`${datasetIds.size} datasets found on ${API_BASE_URL}`);

  const results: ((typeof studies)[number] &
    Awaited<ReturnType<typeof evaluate>>)[] = new Array(studies.length);
  let next = 0;

  // One request at a time per server: the regular workers use them too
  await Promise.all(
    FUJI_SERVERS.map(async (_, worker) => {
      while (next < studies.length) {
        const index = next++;
        const study = studies[index];

        for (let attempt = 0; ; attempt++) {
          const server = FUJI_SERVERS[(worker + attempt) % FUJI_SERVERS.length];
          try {
            const result = await evaluate(server, study.url);
            results[index] = { ...study, ...result };
            console.log(`${study.identifier}: ${result.score}`);
            break;
          } catch (error) {
            console.warn(`${study.identifier} failed on ${server}:`, error);
            if (attempt + 1 >= ATTEMPTS) throw error;
          }
        }
      }
    }),
  );

  // Written only once every study has a score
  fs.writeFileSync(
    args.output,
    `${results.map((result) => JSON.stringify(result)).join("\n")}\n`,
  );
  console.log(`\n✅ Saved ${results.length} scores to ${args.output}`);

  let saved = 0;
  const failed: string[] = [];
  for (const { identifier, url: _url, ...result } of results) {
    const datasetId = datasetIds.get(identifier)!;
    for (let attempt = 1; ; attempt++) {
      try {
        const stored = await submit(datasetId, result, FUJI_JOB_SECRET);
        if (stored === result.score) saved++;
        else console.log(`${identifier}: kept the higher score ${stored}`);
        break;
      } catch (error) {
        console.warn(`${identifier} was not submitted:`, error);
        if (attempt >= ATTEMPTS) {
          failed.push(identifier);
          break;
        }
      }
    }
  }

  console.log(`✅ ${saved} scores are stored on ${API_BASE_URL}`);
  if (failed.length > 0) {
    throw new Error(`Not submitted: ${failed.join(", ")}`);
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
