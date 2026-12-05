import { getRedisClient } from "./redis";
import prisma from "./prisma";

export const USER_DATASETS_CACHE_TTL_SECONDS = 86400; // 1 day
const USER_DATASETS_CACHE_KEY_PREFIX = "users:datasets";

export const getUserDatasetsCacheKey = (userId: string) =>
  `${USER_DATASETS_CACHE_KEY_PREFIX}:${userId}`;

/**
 * Remove the cached dataset list for one or more users.
 * Failures are logged and swallowed so a Redis outage never breaks a write.
 */
export const invalidateUserDatasetsCache = async (
  userIds: string | string[],
) => {
  const ids = Array.isArray(userIds) ? userIds : [userIds];
  if (ids.length === 0) return;

  try {
    await getRedisClient().del(...ids.map(getUserDatasetsCacheKey));
  } catch (error) {
    console.error("Failed to invalidate user datasets cache:", error);
  }
};

/**
 * Remove the cached dataset list for every user that has claimed the dataset.
 */
export const invalidateUserDatasetsCacheForDataset = async (
  datasetId: number,
) => {
  const owners = await prisma.userDataset.findMany({
    where: { datasetId },
    select: { userId: true },
  });

  await invalidateUserDatasetsCache(owners.map((o) => o.userId));
};
