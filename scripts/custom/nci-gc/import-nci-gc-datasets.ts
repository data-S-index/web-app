/**
 * Import the NCI General Commons studies with their MDC citations and the FAIR
 * scores saved by score-nci-gc-datasets.ts.
 *
 * Dry run by default: parses and validates the files and prints what would be
 * inserted, without connecting to the database. Only --commit writes.
 *
 *   pnpm tsx scripts/custom/nci-gc/import-nci-gc-datasets.ts
 *   pnpm tsx scripts/custom/nci-gc/import-nci-gc-datasets.ts --commit
 *
 * Options:
 *   --studies <path>     Studies ndjson (default: the file in ~/Downloads)
 *   --citations <path>   Citations ndjson (default: the file in ~/Downloads)
 *   --scores <path>      FAIR scores ndjson (default: nci_gc_fair_scores.ndjson in
 *                        ~/Downloads). Skipped if the file doesn't exist: run
 *                        again once it does to add the scores.
 *   --commit             Write to the database in DATABASE_URL
 *
 * Everything is written in one transaction, so a failed run leaves nothing
 * behind. Datasets and citations already in the database are left unchanged, and
 * a score only replaces a lower one (as in /api/fuji-job/submit), so the script
 * can be run again safely. A DIndexJob is queued for
 * every dataset that was inserted or got a new citation or score.
 *
 * Values follow s-index-pipeline/automation/datacite_load.py: identifiers are
 * lowercased, and a record without a publication date gets January 1 of the year
 * it was discovered. Unlike there, an undated study that was already cited gets
 * the date of its earliest citation instead.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parseArgs } from "util";
import { z } from "zod";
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
    citations: {
      type: "string",
      default: path.join(DOWNLOADS, "mdc_citations_nci_gc.ndjson"),
    },
    scores: {
      type: "string",
      default: path.join(DOWNLOADS, "nci_gc_fair_scores.ndjson"),
    },
    commit: { type: "boolean", default: false },
  },
});

const PRIMARY_IDENTIFIER_TYPE = "phs_accession";
// The studies were harvested in 2026 and have no publication date
const DISCOVERY_YEAR = 2026;
const RIGHTS_PLACEHOLDER = "not specified in data";

const studySchema = z.object({
  source: z.literal("nci_gc"),
  url: z.url(),
  identifiers: z
    .array(
      z.object({
        identifier: z.string().trim().min(1),
        identifier_type: z.string().trim().min(1),
      }),
    )
    .min(1),
  title: z.string().trim().min(1),
  description: z.string().nullish(),
  version: z.string().nullish(),
  publisher: z.string().nullish(),
  publisher_id: z.string().min(1),
  publication_date: z.coerce.date().optional(),
  pubyear: z.number().int().optional(),
  subjects: z.array(z.string()).default([]),
  creators: z
    .array(
      z.object({
        name: z.string(),
        name_type: z.string().nullish(),
        identifiers: z.array(z.string()).default([]),
        affiliations: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  rights: z.array(z.object({ rights: z.string() })).default([]),
});

const citationSchema = z.object({
  dataset_id: z.string().trim().min(1),
  source: z.array(z.enum(["mdc", "datacite", "openalex"])).min(1),
  citation_link: z.url(),
  citation_weight: z.number().positive(),
  citation_date: z.iso.datetime({ offset: true }),
});

const scoreSchema = z.object({
  identifier: z.string().min(1),
  score: z.number().min(0).max(100),
  evaluationDate: z.iso.datetime({ offset: true }),
  metricVersion: z.string().min(1),
  softwareVersion: z.string().min(1),
});

// Replace control and replacement characters (including newlines) with a space
const clean = (value: string) =>
  value
    .replace(/[\p{Cc}\uFFFD]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();

const readNdjson = <T>(file: string, schema: z.ZodType<T>): T[] =>
  fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .flatMap((line, index) => {
      if (!line.trim()) return [];

      try {
        return [schema.parse(JSON.parse(line))];
      } catch (error) {
        const reason =
          error instanceof z.ZodError ? z.prettifyError(error) : String(error);
        throw new Error(`${file}:${index + 1} is invalid\n${reason}`);
      }
    });

// "controlled" and "Controlled" are the same right: keep the last spelling
const toRights = (rights: { rights: string }[]) => {
  const names = new Map<string, string>();
  for (const right of rights) {
    const name = clean(right.rights);
    if (name && name.toLowerCase() !== RIGHTS_PLACEHOLDER) {
      names.set(name.toLowerCase(), name);
    }
  }

  return [...names.values()];
};

const toDataset = (study: z.infer<typeof studySchema>) => {
  const identifiers = [
    ...new Map(
      study.identifiers.map((item) => {
        const identifier = item.identifier.toLowerCase();
        const identifierType = item.identifier_type.toLowerCase();

        return [
          `${identifierType}:${identifier}`,
          { identifier, identifierType },
        ];
      }),
    ).values(),
  ];
  const primary = identifiers.filter(
    (item) => item.identifierType === PRIMARY_IDENTIFIER_TYPE,
  );
  if (primary.length !== 1) {
    throw new Error(
      `Expected one ${PRIMARY_IDENTIFIER_TYPE} for ${study.url}, found ${primary.length}`,
    );
  }

  const pubYear =
    study.pubyear ?? study.publication_date?.getUTCFullYear() ?? DISCOVERY_YEAR;

  return {
    row: {
      source: study.source,
      identifier: primary[0].identifier,
      identifierType: primary[0].identifierType,
      url: study.url,
      title: clean(study.title),
      description: study.description ? clean(study.description) : null,
      version: study.version ?? null,
      publisher: study.publisher ?? null,
      publisherId: study.publisher_id,
      publishedAt: study.publication_date ?? new Date(Date.UTC(pubYear, 0, 1)),
      pubYear,
      subjects: study.subjects.map(clean).filter(Boolean),
    },
    identifiers,
    authors: study.creators.map((creator) => ({
      nameType: creator.name_type ?? null,
      name: clean(creator.name),
      nameIdentifiers: creator.identifiers.map(clean),
      affiliations: creator.affiliations.map(clean),
    })),
    rights: toRights(study.rights),
    undated: !study.publication_date && !study.pubyear,
    datedByCitation: false,
  };
};

const toCitation = (record: z.infer<typeof citationSchema>) => ({
  identifier: record.dataset_id.toLowerCase(),
  citationLink: record.citation_link,
  citationWeight: record.citation_weight,
  citedDate: new Date(record.citation_date),
  mdc: record.source.includes("mdc"),
  datacite: record.source.includes("datacite"),
  openAlex: record.source.includes("openalex"),
});

const assertUnique = (label: string, keys: string[]) => {
  const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate ${label}: ${duplicates.join(", ")}`);
  }
};

const loadFiles = () => {
  const datasets = readNdjson(args.studies, studySchema).map(toDataset);
  const citations = readNdjson(args.citations, citationSchema).map(toCitation);

  assertUnique(
    "datasets",
    datasets.map(({ row }) => row.identifier),
  );
  assertUnique(
    "citations",
    citations.map((item) => `${item.identifier} ${item.citationLink}`),
  );

  // A study was published by the time it was first cited
  const today = new Date();
  for (const dataset of datasets) {
    if (!dataset.undated) continue;

    const citedDates = citations
      .filter((item) => item.identifier === dataset.row.identifier)
      .map((item) => item.citedDate)
      .filter((date) => date < today)
      .sort((a, b) => a.getTime() - b.getTime());
    if (citedDates.length === 0) continue;

    dataset.row.publishedAt = citedDates[0];
    dataset.row.pubYear = citedDates[0].getUTCFullYear();
    dataset.datedByCitation = true;
  }

  const known = new Set(datasets.map(({ row }) => row.identifier));
  const unmatched = citations.filter((item) => !known.has(item.identifier));
  if (unmatched.length > 0) {
    throw new Error(
      `Citations for datasets that are not in the studies file: ${unmatched.map((item) => item.identifier).join(", ")}`,
    );
  }

  if (!fs.existsSync(args.scores)) return { datasets, citations, scores: [] };

  const scores = readNdjson(args.scores, scoreSchema);
  assertUnique(
    "scores",
    scores.map((item) => item.identifier),
  );
  const scored = new Set(scores.map((item) => item.identifier));
  const unscored = [...known].filter((identifier) => !scored.has(identifier));
  const unknown = [...scored].filter((identifier) => !known.has(identifier));
  if (unscored.length > 0 || unknown.length > 0) {
    throw new Error(
      `Scores don't match the studies. Missing: ${unscored.join(", ") || "none"}. Unknown: ${unknown.join(", ") || "none"}`,
    );
  }

  return { datasets, citations, scores };
};

type ImportData = ReturnType<typeof loadFiles>;

const printSummary = ({ datasets, citations, scores }: ImportData) => {
  const count = (key: "identifiers" | "authors" | "rights") =>
    datasets.reduce((sum, dataset) => sum + dataset[key].length, 0);
  const undated = datasets.filter((dataset) => dataset.undated).length;

  console.log(`Studies:   ${args.studies}`);
  console.log(`Citations: ${args.citations}`);
  console.log(`Scores:    ${args.scores}\n`);
  console.table({
    Dataset: datasets.length,
    DatasetIdentifier: count("identifiers"),
    DatasetAuthor: count("authors"),
    DatasetRights: count("rights"),
    Citation: citations.length,
    FujiScore: scores.length,
  });
  if (scores.length === 0) {
    console.warn(
      `⚠️  No scores file at ${args.scores}: FAIR scores are skipped`,
    );
  }
  if (undated > 0) {
    const dated = datasets.filter((dataset) => dataset.datedByCitation);
    console.warn(
      `⚠️  ${undated} of ${datasets.length} datasets have no publication date: ${dated.length} use their earliest citation, ${undated - dated.length} use the discovery year, ${DISCOVERY_YEAR}`,
    );
    for (const { row } of dated) {
      console.log(
        `   ${row.identifier}: ${row.publishedAt.toISOString().slice(0, 10)}`,
      );
    }
  }
};

const writeToDatabase = async ({ datasets, citations, scores }: ImportData) => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");

  const { host, pathname } = new URL(connectionString);
  console.log(`\nWriting to ${host}${pathname}`);

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const inserted = await tx.dataset.createManyAndReturn({
          data: datasets.map(({ row }) => row),
          skipDuplicates: true,
          select: { id: true, identifier: true },
        });
        const insertedIds = new Map(
          inserted.map(({ id, identifier }) => [identifier, id]),
        );

        // Child rows only for new datasets, so a rerun doesn't duplicate them
        const created = datasets.flatMap((dataset) => {
          const datasetId = insertedIds.get(dataset.row.identifier);

          return datasetId === undefined ? [] : [{ ...dataset, datasetId }];
        });
        await tx.datasetIdentifier.createMany({
          data: created.flatMap(({ datasetId, identifiers }) =>
            identifiers.map((item) => ({ datasetId, ...item })),
          ),
        });
        await tx.datasetAuthor.createMany({
          data: created.flatMap(({ datasetId, authors }) =>
            authors.map((author) => ({ datasetId, ...author })),
          ),
        });
        await tx.datasetRights.createMany({
          data: created.flatMap(({ datasetId, rights }) =>
            rights.map((name) => ({ datasetId, name })),
          ),
        });

        // Citations can also belong to datasets that were already there
        const stored = await tx.dataset.findMany({
          where: {
            identifierType: PRIMARY_IDENTIFIER_TYPE,
            identifier: { in: datasets.map(({ row }) => row.identifier) },
          },
          select: { id: true, identifier: true },
        });
        const storedIds = new Map(
          stored.map(({ id, identifier }) => [identifier, id]),
        );
        const requireId = (identifier: string) => {
          const datasetId = storedIds.get(identifier);
          if (datasetId === undefined) {
            throw new Error(`Dataset ${identifier} was not found`);
          }

          return datasetId;
        };
        const newCitations = await tx.citation.createManyAndReturn({
          data: citations.map(({ identifier, ...citation }) => ({
            datasetId: requireId(identifier),
            ...citation,
          })),
          skipDuplicates: true,
          select: { datasetId: true },
        });

        const scoreRows = scores.map(
          ({ identifier, evaluationDate, ...score }) => ({
            datasetId: requireId(identifier),
            evaluationDate: new Date(evaluationDate),
            ...score,
          }),
        );
        const newScores = await tx.fujiScore.createManyAndReturn({
          data: scoreRows,
          skipDuplicates: true,
          select: { datasetId: true },
        });
        const savedScoreIds = new Set(
          newScores.map(({ datasetId }) => datasetId),
        );
        for (const { datasetId, ...score } of scoreRows) {
          if (savedScoreIds.has(datasetId)) continue;

          const { count } = await tx.fujiScore.updateMany({
            where: {
              datasetId,
              OR: [{ score: null }, { score: { lt: score.score } }],
            },
            data: score,
          });
          if (count > 0) savedScoreIds.add(datasetId);
        }

        const changedIds = new Set([
          ...insertedIds.values(),
          ...newCitations.map(({ datasetId }) => datasetId),
          ...savedScoreIds,
        ]);
        const jobs = await tx.dIndexJob.createMany({
          data: [...changedIds].map((datasetId) => ({ datasetId })),
          skipDuplicates: true,
        });

        return {
          datasetIds: [...insertedIds.values()],
          citations: newCitations.length,
          scores: savedScoreIds.size,
          queued: jobs.count,
        };
      },
      { timeout: 60_000 },
    );

    console.log(
      `✅ Datasets: ${result.datasetIds.length} inserted, ${datasets.length - result.datasetIds.length} already there`,
    );
    console.log(
      `✅ Citations: ${result.citations} inserted, ${citations.length - result.citations} already there`,
    );
    console.log(
      `✅ FAIR scores: ${result.scores} saved, ${scores.length - result.scores} unchanged`,
    );
    console.log(`✅ D-index jobs queued: ${result.queued}`);
    if (result.datasetIds.length > 0) {
      console.log(`Inserted dataset ids: ${result.datasetIds.join(", ")}`);
    }
  } finally {
    await prisma.$disconnect();
  }
};

const main = async () => {
  const data = loadFiles();
  printSummary(data);

  if (!args.commit) {
    console.log(
      "\nDry run: the database was not contacted. Use --commit to write.",
    );

    return;
  }

  await writeToDatabase(data);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
