import { getRedisClient } from "./redis";

export const DATASET_CACHE_TTL_SECONDS = 86400; // 1 day

// scripts/schedule/update-d-index.ts builds the index key by hand; keep in sync.
export const getDatasetCacheKey = (datasetId: number) =>
  `dataset:index:${datasetId}`;
export const getDatasetCitationsCacheKey = (datasetId: number) =>
  `dataset:citations:${datasetId}`;
export const getDatasetMentionsCacheKey = (datasetId: number) =>
  `dataset:mentions:${datasetId}`;

/**
 * Parse a dataset id route param. Returns null unless it is a positive integer.
 */
export const parseDatasetId = (value: string | undefined): number | null => {
  const n = Number.parseInt(value ?? "", 10);

  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Return the cached JSON value for key, or run load() and cache its result.
 * Redis failures fall through to load() so an outage never breaks a read.
 * A null result is not cached, so a missing dataset is found once it is added.
 */
export const withDatasetCache = async <T>(
  key: string,
  load: () => Promise<T | null>,
): Promise<{ value: T | null; hit: boolean }> => {
  const redis = getRedisClient();

  try {
    const cached = await redis.get(key);
    if (cached) return { value: JSON.parse(cached) as T, hit: true };
  } catch (error) {
    console.error(`Failed to read dataset cache ${key}:`, error);
  }

  const value = await load();

  if (value !== null) {
    try {
      await redis.setex(key, DATASET_CACHE_TTL_SECONDS, JSON.stringify(value));
    } catch (error) {
      console.error(`Failed to write dataset cache ${key}:`, error);
    }
  }

  return { value, hit: false };
};

/**
 * Remove the cached dataset detail (score, d-index, counts) for a dataset.
 * Failures are logged and swallowed so a Redis outage never breaks a write.
 */
export const invalidateDatasetCache = async (datasetId: number) => {
  try {
    await getRedisClient().del(getDatasetCacheKey(datasetId));
  } catch (error) {
    console.error("Failed to invalidate dataset cache:", error);
  }
};
