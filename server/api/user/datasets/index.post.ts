import { z } from "zod";

const attachDatasetsSchema = z.object({
  datasetIds: z.array(z.number()),
});

export default defineEventHandler(async (event) => {
  const session = await requireCurrentUserSession(event);

  const { user } = session;
  const userId = user.id;

  const body = await readValidatedBody(event, (b) =>
    attachDatasetsSchema.safeParse(b),
  );

  if (!body.success) {
    console.log(body.error);

    throw createError({
      statusCode: 400,
      statusMessage: "Missing dataset information",
    });
  }

  const { datasetIds } = body.data;

  await prisma.userDataset.createMany({
    data: datasetIds.map((datasetId) => ({
      userId: userId,
      datasetId: datasetId,
    })),
    // Claiming a dataset again is a no-op
    skipDuplicates: true,
  });

  await invalidateUserDatasetsCache(userId);

  return { message: "Datasets attached to user" };
});
