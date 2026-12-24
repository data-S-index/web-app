const CACHE_TTL_SECONDS = 86400; // 1 day
const CACHE_KEY_PREFIX = "search:datasets";

// Matches a leading "publisher:" scope prefix, e.g. `publisher:"Dryad"`.
const PUBLISHER_SCOPE_PREFIX = /^publisher:\s*/i;

// If the term starts with "publisher:", scope the search to just the
// publisher field via Meilisearch's attributesToSearchOn instead of
// searching every searchable attribute. An empty remainder (bare
// "publisher:") is treated as a normal, unscoped search term.
function parsePublisherScopedQuery(rawTerm: string): {
  query: string;
  attributesToSearchOn?: string[];
} {
  const trimmed = rawTerm.trim();
  const match = trimmed.match(PUBLISHER_SCOPE_PREFIX);
  if (!match) return { query: rawTerm };

  const remainder = trimmed.slice(match[0].length).trim();
  if (!remainder) return { query: rawTerm };

  return { query: remainder, attributesToSearchOn: ["publisher"] };
}

// Public dataset search - no auth required. Returns a paginated list of datasets.
export default defineEventHandler(async (event) => {
  const queryStartTime = performance.now();

  const query = getQuery(event);
  const searchTerm = (query.q as string) || "";
  const page = parseInt(query.page as string) || 1;

  const limit = 20;
  const MEILISEARCH_MAX_RESULTS = 1000;
  const maxOffset = MEILISEARCH_MAX_RESULTS - limit;
  const maxPage = Math.floor(MEILISEARCH_MAX_RESULTS / limit);
  const offset = (page - 1) * limit;

  if (!searchTerm.trim()) {
    return {
      datasets: [],
      total: 0,
      page,
      limit,
      queryDuration: "0ms",
    };
  }

  const cacheKey = `${CACHE_KEY_PREFIX}:${searchTerm.trim().toLowerCase()}:${page}`;
  const redis = getRedisClient();
  const cached = await redis.get(cacheKey);
  if (cached) {
    setHeader(event, "X-Cache", "HIT");

    const queryEndTime = performance.now();
    const queryDuration = queryEndTime - queryStartTime;
    const executionTime =
      queryDuration > 1000
        ? `${(queryDuration / 1000).toFixed(2)}s`
        : `${queryDuration.toFixed(2)}ms`;

    return { ...JSON.parse(cached), queryDuration: executionTime };
  }

  try {
    const validatedOffset = Math.min(offset, maxOffset);
    const validatedPageForOffset =
      validatedOffset !== offset
        ? Math.floor(validatedOffset / limit) + 1
        : page;

    const { query, attributesToSearchOn } =
      parsePublisherScopedQuery(searchTerm);

    const index = meilisearch.index("dataset");
    const searchResults = await index.search(query, {
      limit,
      offset: validatedOffset,
      showRankingScore: true,
      ...(attributesToSearchOn ? { attributesToSearchOn } : {}),
    });

    const rankingScoreByDatasetId = new Map<number, number>();
    const datasetIds = searchResults.hits
      .map((hit) => {
        const { id, _rankingScore } = hit as Record<string, unknown>;
        const numericId = typeof id === "string" ? parseInt(id, 10) : id;

        if (
          typeof numericId === "number" &&
          !isNaN(numericId) &&
          typeof _rankingScore === "number"
        ) {
          rankingScoreByDatasetId.set(numericId, _rankingScore);
        }

        return numericId;
      })
      .filter(
        (id): id is number => typeof id === "number" && !isNaN(id),
      ) as number[];

    if (datasetIds.length === 0) {
      const queryEndTime = performance.now();
      const queryDuration = queryEndTime - queryStartTime;
      const executionTime =
        queryDuration > 1000
          ? `${(queryDuration / 1000).toFixed(2)}s`
          : `${queryDuration.toFixed(2)}ms`;

      const rawTotalCount = searchResults.estimatedTotalHits || 0;
      const totalCount = Math.min(rawTotalCount, MEILISEARCH_MAX_RESULTS);

      const emptyResult = {
        datasets: [],
        total: totalCount,
        page,
        limit,
        queryDuration: executionTime,
      };
      await redis.setex(
        cacheKey,
        CACHE_TTL_SECONDS,
        JSON.stringify(emptyResult),
      );
      setHeader(event, "X-Cache", "MISS");

      return emptyResult;
    }

    const datasets = await prisma.dataset.findMany({
      where: {
        id: { in: datasetIds },
      },
      select: {
        id: true,
        title: true,
        description: true,
        version: true,
        identifier: true,
        identifierType: true,
        publishedAt: true,
      },
    });

    // Counted separately: Prisma's `_count` select aggregates the whole
    // Citation and Mention tables before filtering, which doesn't use the index.
    const [citationCounts, mentionCounts] = await Promise.all([
      prisma.citation.groupBy({
        by: ["datasetId"],
        where: { datasetId: { in: datasetIds } },
        _count: { _all: true },
      }),
      prisma.mention.groupBy({
        by: ["datasetId"],
        where: { datasetId: { in: datasetIds } },
        _count: { _all: true },
      }),
    ]);
    const citationCountByDataset = new Map(
      citationCounts.map((c) => [c.datasetId, c._count._all]),
    );
    const mentionCountByDataset = new Map(
      mentionCounts.map((m) => [m.datasetId, m._count._all]),
    );

    const dIndexRows = await prisma.dIndex.findMany({
      where: { datasetId: { in: datasetIds } },
      orderBy: { year: "desc" },
      select: { datasetId: true, score: true },
    });
    const dIndexByDatasetId = new Map<number, number>();
    for (const row of dIndexRows) {
      if (!dIndexByDatasetId.has(row.datasetId)) {
        dIndexByDatasetId.set(row.datasetId, row.score);
      }
    }

    const authors = await prisma.datasetAuthor.findMany({
      where: {
        datasetId: { in: datasetIds },
      },
      select: {
        datasetId: true,
        name: true,
      },
    });

    const authorsByDataset = authors.reduce(
      (acc: Record<number, Array<{ name: string }>>, author) => {
        if (!acc[author.datasetId]) {
          acc[author.datasetId] = [];
        }
        acc[author.datasetId]?.push({ name: author.name });

        return acc;
      },
      {} as Record<number, Array<{ name: string }>>,
    );

    const datasetMap = new Map(datasets.map((d) => [d.id, d]));
    const formattedDatasets = datasetIds
      .map((id: number) => {
        const dataset = datasetMap.get(id);
        if (!dataset) return null;

        const datasetAuthors = authorsByDataset[dataset.id] || [];
        const authorsNamesString = datasetAuthors
          .map((author: { name: string }) => author.name)
          .join("; ");

        return {
          id: dataset.id,
          title: dataset.title,
          authors: authorsNamesString,
          version: dataset.version,
          identifier: dataset.identifier,
          identifierType: dataset.identifierType,
          publishedAt: dataset.publishedAt,
          dIndex: dIndexByDatasetId.get(dataset.id) ?? 0,
          citationCount: citationCountByDataset.get(dataset.id) ?? 0,
          mentionCount: mentionCountByDataset.get(dataset.id) ?? 0,
          rankingScore: rankingScoreByDatasetId.get(dataset.id),
        };
      })
      .filter(
        (
          item,
        ): item is {
          id: number;
          title: string;
          authors: string;
          version: string | null;
          identifier: string;
          identifierType: string;
          publishedAt: Date;
          dIndex: number;
          citationCount: number;
          mentionCount: number;
          rankingScore: number | undefined;
        } => item !== null,
      );

    const rawTotalCount = searchResults.estimatedTotalHits || 0;
    const totalCount = Math.min(rawTotalCount, MEILISEARCH_MAX_RESULTS);
    const calculatedMaxPage =
      totalCount > 0 ? Math.ceil(totalCount / limit) : 1;
    const actualMaxPage = Math.min(calculatedMaxPage, maxPage);
    const validatedPage = Math.max(
      1,
      Math.min(validatedPageForOffset, actualMaxPage),
    );

    const queryEndTime = performance.now();
    const queryDuration = queryEndTime - queryStartTime;
    const executionTime =
      queryDuration > 1000
        ? `${(queryDuration / 1000).toFixed(2)}s`
        : `${queryDuration.toFixed(2)}ms`;

    const finalTotal = Math.min(totalCount, MEILISEARCH_MAX_RESULTS);

    const result = {
      datasets: formattedDatasets,
      total: finalTotal,
      page: validatedPage,
      limit,
      queryDuration: executionTime,
    };
    await redis.setex(cacheKey, CACHE_TTL_SECONDS, JSON.stringify(result));
    setHeader(event, "X-Cache", "MISS");

    return result;
  } catch (error) {
    console.error("Search error:", error);
    throw createError({
      statusCode: 500,
      statusMessage:
        "Search failed. Please ensure Meilisearch is configured and the dataset index exists.",
    });
  }
});
