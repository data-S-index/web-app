export default defineEventHandler(async (event) => {
  const { datasetid } = event.context.params as { datasetid: string };
  const datasetId = parseDatasetId(datasetid);

  if (datasetId === null) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid dataset id",
    });
  }

  const { value, hit } = await withDatasetCache(
    getDatasetMentionsCacheKey(datasetId),
    () =>
      prisma.mention.findMany({
        where: { datasetId },
        select: {
          mentionLink: true,
          mentionWeight: true,
          source: true,
          mentionedDate: true,
        },
      }),
  );
  setHeader(event, "X-Cache", hit ? "HIT" : "MISS");

  return value ?? [];
});
