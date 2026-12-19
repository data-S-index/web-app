# NCI General Commons datasets

Scripts that load the NCI General Commons studies into Scholar Data, score them, calculate their d-index and add them to search.

## Before you start

Run everything from the repo root. `.env` needs:

| Variable                                     | Used by                                                       |
| -------------------------------------------- | ------------------------------------------------------------- |
| `DATABASE_URL`                               | All four scripts (the import only with `--commit`)            |
| `FUJI_JOB_SECRET`                            | Step 2. Must be the secret of the site the scores are sent to |
| `MEILISEARCH_API_URL`, `MEILISEARCH_API_KEY` | Step 4, with `--commit`                                       |

Check which database `DATABASE_URL` points to first: `--commit` writes to it, and it may be the live one.

The input files are read from `~/Downloads`:

- `nci_gc_studies_2026-12-18-collapsed-slim.ndjson`: the studies
- `mdc_citations_nci_gc.ndjson`: their citations

Use `--studies` and `--citations` for files somewhere else. Each script lists its options at the top of the file.

## Run in this order

Steps 1, 3 and 4 are dry runs without `--commit`. Run them that way first and check the output.

### 1. Import the datasets and citations

```bash
pnpm tsx scripts/custom/nci-gc/import-nci-gc-datasets.ts
pnpm tsx scripts/custom/nci-gc/import-nci-gc-datasets.ts --commit
```

Datasets and citations that are already in the database are left unchanged. If `~/Downloads/nci_gc_fair_scores.ndjson` exists from an earlier run of step 2, its scores are imported too.

### 2. Score the datasets

```bash
pnpm tsx scripts/custom/nci-gc/score-nci-gc-datasets.ts
```

**This step has no dry run.** It scores every study with FUJI, saves the results to `~/Downloads/nci_gc_fair_scores.ndjson` and sends them to `https://scholardata.io`. Use `--api <url>` for another site.

The site must use the same database as `DATABASE_URL`. The script checks every dataset id against the site and stops before scoring if one doesn't match. The site keeps its current score if that is higher, and queues a d-index job for each score it saves.

### 3. Calculate the d-index

```bash
pnpm tsx scripts/custom/nci-gc/update-nci-gc-d-index.ts
pnpm tsx scripts/custom/nci-gc/update-nci-gc-d-index.ts --commit
```

Calculates only the datasets with a queued job, without waiting for the rest of the d-index queue. It stops if a dataset has no FAIR score. `0 queued` means there is nothing left to calculate.

### 4. Add the datasets to search

```bash
pnpm tsx scripts/custom/nci-gc/index-nci-gc-datasets.ts
pnpm tsx scripts/custom/nci-gc/index-nci-gc-datasets.ts --commit
```

Sends all datasets to the Meilisearch `dataset` index as one task and waits up to 10 minutes for it to finish. The rest of the index is left unchanged.

Search results are cached for a day, so a recent search may not show the new datasets right away.

## Running again

Every step can be run again safely. If a step fails, fix the cause and run the same step again before going on. Run step 4 again whenever the title, authors, subjects, publisher or publication date of a dataset changes.
