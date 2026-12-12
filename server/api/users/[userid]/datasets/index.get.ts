export default defineEventHandler(async (event) => {
  const { userid } = event.context.params as { userid: string };
  const userId = userid;

  const cacheKey = getUserDatasetsCacheKey(userId);
  const redis = getRedisClient();

  // Owners always get fresh data (the result is still written to the cache
  // below); everyone else, including logged-out visitors, can be served from it
  const session = await getCurrentUserSession(event);
  const isOwner = session.user?.id === userId;

  if (!isOwner) {
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        setHeader(event, "X-Cache", "HIT");

        return JSON.parse(cached);
      }
    } catch (error) {
      console.error("Failed to read user datasets cache:", error);
    }
  }

  const userDatasets = await prisma.userDataset.findMany({
    where: {
      userId,
    },
    orderBy: { dataset: { publishedAt: "desc" } },
    include: {
      dataset: {
        include: {
          _count: {
            select: {
              citations: true,
              mentions: true,
            },
          },
          fujiScore: {
            select: {
              score: true,
              evaluationDate: true,
              metricVersion: true,
              softwareVersion: true,
            },
          },
          dindices: {
            select: {
              score: true,
              year: true,
            },
            orderBy: {
              year: "desc",
            },
          },
          datasetAuthors: {
            select: {
              name: true,
              nameType: true,
              affiliations: true,
              nameIdentifiers: true,
            },
          },
        },
      },
    },
  });

  // Find dataset that don't have a fuji score
  const datasetIDsWithoutFujiScore = userDatasets
    .filter((dataset) => !dataset.dataset.fujiScore)
    .map((dataset) => dataset.datasetId);

  // Queue a job for each dataset that doesn't have a fuji score
  if (datasetIDsWithoutFujiScore.length > 0) {
    await prisma.fujiJob.createMany({
      data: datasetIDsWithoutFujiScore.map((datasetId) => ({ datasetId })),
      skipDuplicates: true,
    });
  }

  try {
    await redis.setex(
      cacheKey,
      USER_DATASETS_CACHE_TTL_SECONDS,
      JSON.stringify(userDatasets),
    );
  } catch (error) {
    console.error("Failed to write user datasets cache:", error);
  }
  setHeader(event, "X-Cache", isOwner ? "BYPASS" : "MISS");

  return userDatasets;
});
