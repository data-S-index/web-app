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
    getDatasetCitationsCacheKey(datasetId),
    () =>
      prisma.citation.findMany({
        where: { datasetId },
        select: {
          citationLink: true,
          datacite: true,
          citationWeight: true,
          mdc: true,
          openAlex: true,
          citedDate: true,
        },
        orderBy: {
          citedDate: "desc",
        },
      }),
  );
  setHeader(event, "X-Cache", hit ? "HIT" : "MISS");

  return value ?? [];
});
