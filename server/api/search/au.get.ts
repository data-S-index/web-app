const CACHE_TTL_SECONDS = 86400; // 1 day
const CACHE_KEY_PREFIX = "search:au:v2"; // v2: one list across both indexes

// Public search - no auth required. Returns a paginated list of users (regular + automated), with regular users first.
export default defineEventHandler(async (event) => {
  const queryStartTime = performance.now();

  const query = getQuery(event);
  const searchTerm = (query.q as string) || "";
  const page = parseInt(query.page as string) || 1;
  const profileType = (query.type as string) || "all";

  const limit = 20;
  const MEILISEARCH_MAX_RESULTS = 1000;
  const maxPage = Math.floor(MEILISEARCH_MAX_RESULTS / limit);
  const requestedPage = Math.min(Math.max(page, 1), maxPage);
  const offset = (requestedPage - 1) * limit;

  if (!searchTerm.trim()) {
    return {
      users: [],
      total: 0,
      page,
      limit,
      queryDuration: "0ms",
    };
  }

  const cacheKey = `${CACHE_KEY_PREFIX}:${searchTerm.trim().toLowerCase()}:${page}:${profileType}`;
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
    const auIndex = meilisearch.index("automated-user");
    const userIndex = meilisearch.index("user");

    // Page through both indexes as one list: every regular user, then the
    // automated users. Where the automated users start depends on the number of
    // regular users, so that search goes first and asks for an exact total
    // (page/hitsPerPage) instead of an estimate. The user index may be missing.
    const noUsers = { hits: [], totalHits: 0 };
    const userSearchResults =
      profileType !== "au"
        ? await userIndex
            .search(searchTerm, {
              page: requestedPage,
              hitsPerPage: limit,
              showRankingScore: true,
            })
            .catch(() => noUsers)
        : noUsers;

    // Fill what is left of the page. A limit of 0 still returns the total.
    const auSearchResults =
      profileType !== "user"
        ? await auIndex.search(searchTerm, {
            limit: limit - userSearchResults.hits.length,
            offset: Math.max(0, offset - userSearchResults.totalHits),
            showRankingScore: true,
          })
        : { hits: [], estimatedTotalHits: 0 };

    type AuHit = {
      id: string | number;
      name?: string;
      nameIdentifiers?: string[];
      affiliations?: string[];
      _rankingScore?: number;
    };

    type UserHit = {
      id: string;
      name?: string;
      nameIdentifiers?: string[];
      affiliations?: string[];
      _rankingScore?: number;
    };

    const parseAuId = (id: string | number): number | null => {
      const n = typeof id === "number" ? id : parseInt(String(id), 10);

      return Number.isFinite(n) && n > 0 ? n : null;
    };

    const auHits = (auSearchResults.hits as AuHit[]) || [];
    const userHits = (userSearchResults.hits as UserHit[]) || [];

    const auIds = auHits
      .map((h) => parseAuId(h.id))
      .filter((id): id is number => id != null);

    const userIds = userHits
      .map((h) => String(h.id))
      .filter((id) => id.length > 0);

    // Enrich automated users
    const [auCountRows, sindexRows] =
      auIds.length > 0
        ? await Promise.all([
            prisma.automatedUserDataset.groupBy({
              by: ["automatedUserId"],
              where: { automatedUserId: { in: auIds } },
              _count: { automatedUserId: true },
            }),
            prisma.automatedUserSIndex.findMany({
              where: { automatedUserId: { in: auIds } },
              orderBy: { year: "desc" },
              select: { automatedUserId: true, score: true },
            }),
          ])
        : [[], []];

    const auCountByUserId = new Map(
      auCountRows.map((r) => [r.automatedUserId, r._count.automatedUserId]),
    );
    const sindexByUserId = new Map<number, number>();
    for (const row of sindexRows) {
      if (!sindexByUserId.has(row.automatedUserId)) {
        sindexByUserId.set(row.automatedUserId, row.score);
      }
    }

    // Enrich regular users
    const [userCountRows, userDatasetRows] =
      userIds.length > 0
        ? await Promise.all([
            prisma.userDataset.groupBy({
              by: ["userId"],
              where: { userId: { in: userIds } },
              _count: { userId: true },
            }),
            prisma.userDataset.findMany({
              where: { userId: { in: userIds } },
              select: { userId: true, datasetId: true },
            }),
          ])
        : [[], []];

    const userCountById = new Map(
      userCountRows.map((r) => [r.userId, r._count.userId]),
    );

    const userDatasetIds = [
      ...new Set(userDatasetRows.map((ud) => ud.datasetId)),
    ];

    const userDindexRows =
      userDatasetIds.length > 0
        ? await prisma.dIndex.findMany({
            where: { datasetId: { in: userDatasetIds } },
            orderBy: { year: "desc" },
            select: { datasetId: true, score: true },
          })
        : [];

    const latestScoreByDataset = new Map<number, number>();
    for (const row of userDindexRows) {
      if (!latestScoreByDataset.has(row.datasetId)) {
        latestScoreByDataset.set(row.datasetId, row.score);
      }
    }

    const userSIndexById = new Map<string, number>();
    for (const ud of userDatasetRows) {
      const score = latestScoreByDataset.get(ud.datasetId) ?? 0;
      userSIndexById.set(
        ud.userId,
        (userSIndexById.get(ud.userId) ?? 0) + score,
      );
    }

    // Build result arrays
    const regularUsers = userHits
      .map((hit) => {
        const id = String(hit.id);
        if (!id) return null;

        return {
          id,
          name: hit.name ?? "",
          nameIdentifiers: hit.nameIdentifiers ?? [],
          affiliations: hit.affiliations ?? [],
          datasetCount: userCountById.get(id) ?? 0,
          sIndex: userSIndexById.get(id) ?? 0,
          profileType: "user" as const,
          rankingScore: hit._rankingScore,
        };
      })
      .filter((u): u is NonNullable<typeof u> => u != null);

    const automatedUsers = auHits
      .map((hit) => {
        const id = parseAuId(hit.id);
        if (id == null) return null;

        return {
          id,
          name: hit.name ?? "",
          nameIdentifiers: hit.nameIdentifiers ?? [],
          affiliations: hit.affiliations ?? [],
          datasetCount: auCountByUserId.get(id) ?? 0,
          sIndex: sindexByUserId.get(id) ?? 0,
          profileType: "au" as const,
          rankingScore: hit._rankingScore,
        };
      })
      .filter((u): u is NonNullable<typeof u> => u != null);

    // Regular users appear first
    const users = [...regularUsers, ...automatedUsers];

    const rawAuTotal = auSearchResults.estimatedTotalHits || 0;
    const rawUserTotal = userSearchResults.totalHits || 0;
    const totalCount = Math.min(
      rawAuTotal + rawUserTotal,
      MEILISEARCH_MAX_RESULTS,
    );

    const calculatedMaxPage =
      totalCount > 0 ? Math.ceil(totalCount / limit) : 1;
    const actualMaxPage = Math.min(calculatedMaxPage, maxPage);
    const validatedPage = Math.min(requestedPage, actualMaxPage);

    const queryEndTime = performance.now();
    const queryDuration = queryEndTime - queryStartTime;
    const executionTime =
      queryDuration > 1000
        ? `${(queryDuration / 1000).toFixed(2)}s`
        : `${queryDuration.toFixed(2)}ms`;

    const result = {
      users,
      total: totalCount,
      page: validatedPage,
      limit,
      queryDuration: executionTime,
    };
    await redis.setex(cacheKey, CACHE_TTL_SECONDS, JSON.stringify(result));
    setHeader(event, "X-Cache", "MISS");

    return result;
  } catch (error) {
    console.error("AU search error:", error);
    throw createError({
      statusCode: 500,
      statusMessage:
        "Search failed. Please ensure Meilisearch is configured and the automated-users index exists.",
    });
  }
});
