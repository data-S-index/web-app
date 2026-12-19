/**
 * Add the NCI General Commons datasets to the Meilisearch "dataset" index, so
 * they show up in search. Run import-nci-gc-datasets.ts --commit first.
 *
 * Dry run by default: reads the database and prints a sample document, without
 * contacting Meilisearch.
 *
 *   pnpm tsx scripts/custom/nci-gc/index-nci-gc-datasets.ts
 *   pnpm tsx scripts/custom/nci-gc/index-nci-gc-datasets.ts --commit
 *
 * Options:
 *   --studies <path>   Studies ndjson (default: the file in ~/Downloads)
 *   --commit           Write to the Meilisearch in MEILISEARCH_API_URL
 *
 * Documents are keyed by Dataset.id and have the same fields as those of
 * s-index-pipeline/automation/datacite_index.py, plus the publisher, which
 * "publisher:" searches use. Running again replaces them, and the rest of the
 * index is left unchanged.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parseArgs } from "util";
import { Meilisearch } from "meilisearch";
import { PrismaClient } from "../../../shared/generated/client";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";

const { values: args } = parseArgs({
  options: {
    studies: {
      type: "string",
      default: path.join(
        os.homedir(),
        "Downloads",
        "nci_gc_studies_2026-12-18-collapsed-slim.ndjson",
      ),
    },
    commit: { type: "boolean", default: false },
  },
});

const PRIMARY_IDENTIFIER_TYPE = "phs_accession";
const TASK_TIMEOUT_MS = 10 * 60 * 1000;

interface Study {
  url: string;
  identifiers: { identifier: string; identifier_type: string }[];
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const main = async () => {
  const identifiers = fs
    .readFileSync(args.studies, "utf-8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const study = JSON.parse(line) as Study;
      const primary = study.identifiers.find(
        (item) => item.identifier_type === PRIMARY_IDENTIFIER_TYPE,
      );
      if (!primary) {
        throw new Error(`No ${PRIMARY_IDENTIFIER_TYPE} for ${study.url}`);
      }

      return primary.identifier.toLowerCase();
    });

  const datasets = await prisma.dataset.findMany({
    where: {
      identifierType: PRIMARY_IDENTIFIER_TYPE,
      identifier: { in: identifiers },
    },
    orderBy: { id: "asc" },
    select: {
      id: true,
      identifier: true,
      title: true,
      publisher: true,
      publishedAt: true,
      subjects: true,
      datasetAuthors: {
        orderBy: { id: "asc" },
        select: { name: true, nameIdentifiers: true },
      },
    },
  });

  const found = new Set(datasets.map(({ identifier }) => identifier));
  const missing = identifiers.filter((identifier) => !found.has(identifier));
  if (missing.length > 0) {
    throw new Error(
      `Not in the database: ${missing.join(", ")}. Run import-nci-gc-datasets.ts --commit first.`,
    );
  }

  const documents = datasets.map(
    ({ datasetAuthors, publishedAt, publisher, ...dataset }) => ({
      ...dataset,
      ...(publisher ? { publisher } : {}),
      publishedAt: publishedAt.toISOString().replace("Z", "+00:00"),
      authors: datasetAuthors.map(({ name }) => name),
      nameIdentifiers: [
        ...new Set(
          datasetAuthors
            .flatMap((author) => author.nameIdentifiers)
            .filter((item) => item.trim()),
        ),
      ],
    }),
  );
  console.log(`${documents.length} datasets to index. First document:`);
  console.log(JSON.stringify(documents[0], null, 2));

  if (!args.commit) {
    console.log(
      "\nDry run: Meilisearch was not contacted. Use --commit to write.",
    );

    return;
  }

  const { MEILISEARCH_API_KEY, MEILISEARCH_API_URL } = process.env;
  if (!MEILISEARCH_API_KEY || !MEILISEARCH_API_URL) {
    throw new Error("MEILISEARCH_API_KEY and MEILISEARCH_API_URL must be set");
  }
  console.log(`\nWriting to ${new URL(MEILISEARCH_API_URL).host}`);

  const client = new Meilisearch({
    host: MEILISEARCH_API_URL.replace(/\/$/, ""),
    apiKey: MEILISEARCH_API_KEY,
  });
  const { taskUid } = await client
    .index("dataset")
    .addDocuments(documents, { primaryKey: "id" });
  console.log(`Queued as task ${taskUid}, waiting for it to finish...`);

  const task = await client.tasks.waitForTask(taskUid, {
    timeout: TASK_TIMEOUT_MS,
    interval: 1000,
  });
  if (task.status !== "succeeded") {
    throw new Error(
      `Meilisearch task ${taskUid} ${task.status}: ${task.error?.message}`,
    );
  }
  console.log(`✅ Indexed ${documents.length} datasets`);
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
