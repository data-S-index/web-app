// Live job data that's cheap to read: the FUJI queue stays small because the
// worker deletes rows as it goes, and IngestLog has one row per source and day.
// Figures that need a full scan are precomputed into /api/metrics instead.
const CACHE_TTL_MS = 3 * 60 * 60 * 1000;

let cached: Awaited<ReturnType<typeof loadDatabaseStatus>> | null = null;
let cachedAt = 0;

// FUJI runs continuously on its own server rather than in GitHub Actions, so
// its health comes from the database and is refreshed more often.
const FUJI_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedFuji: Awaited<ReturnType<typeof loadFujiStatus>> | null = null;
let cachedFujiAt = 0;

// Every query here uses an index (FujiScore.updated, and FujiJob stays small)
async function loadFujiStatus() {
  const now = Date.now();
  const hourAgo = new Date(now - 60 * 60 * 1000);
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000);

  const [queue, latest, scoredLastHour, scoredLast24h] = await Promise.all([
    prisma.fujiJob.aggregate({ _count: true, _min: { created: true } }),
    prisma.fujiScore.aggregate({ _max: { updated: true } }),
    prisma.fujiScore.count({ where: { updated: { gte: hourAgo } } }),
    prisma.fujiScore.count({ where: { updated: { gte: dayAgo } } }),
  ]);

  return {
    queue: {
      pending: queue._count,
      oldest: queue._min.created?.toISOString() ?? null,
    },
    // Submit only writes a score that beats the stored one, so these count
    // added or improved scores, not every dataset the worker evaluated
    lastScoredAt: latest._max.updated?.toISOString() ?? null,
    scoredLastHour,
    scoredLast24h,
    checkedAt: new Date(now).toISOString(),
  };
}

async function loadDatabaseStatus() {
  const [ingest, latest] = await Promise.all([
    prisma.ingestLog.groupBy({
      by: ["source"],
      orderBy: { source: "asc" },
      _count: { _all: true, indexedAt: true },
      _max: { day: true, harvestedAt: true, indexedAt: true },
      _sum: { records: true, inserted: true, failed: true },
    }),
    prisma.ingestLog.findMany({
      distinct: ["source"],
      orderBy: [{ source: "asc" }, { harvestedAt: "desc" }],
      select: { source: true, runUrl: true },
    }),
  ]);

  return {
    ingest: ingest.map((row) => ({
      source: row.source,
      days: row._count._all,
      daysNotIndexed: row._count._all - row._count.indexedAt,
      latestDay: row._max.day?.toISOString().slice(0, 10) ?? null,
      lastHarvestedAt: row._max.harvestedAt?.toISOString() ?? null,
      lastIndexedAt: row._max.indexedAt?.toISOString() ?? null,
      records: row._sum.records ?? 0,
      inserted: row._sum.inserted ?? 0,
      failed: row._sum.failed ?? 0,
      lastRunUrl: latest.find((l) => l.source === row.source)?.runUrl ?? null,
    })),
    checkedAt: new Date().toISOString(),
  };
}

export default defineEventHandler(async () => {
  const now = Date.now();

  await Promise.all([
    (async () => {
      if (cached === null || now - cachedAt > CACHE_TTL_MS) {
        cached = await loadDatabaseStatus();
        cachedAt = now;
      }
    })(),
    (async () => {
      if (cachedFuji === null || now - cachedFujiAt > FUJI_CACHE_TTL_MS) {
        cachedFuji = await loadFujiStatus();
        cachedFujiAt = now;
      }
    })(),
  ]);

  const { queue: fujiQueue, ...fuji } = cachedFuji!;

  // queues.fuji keeps its shape, as the FUJI worker reads it for its ETA
  return {
    ...cached!,
    queues: { fuji: fujiQueue },
    fuji,
  };
});
