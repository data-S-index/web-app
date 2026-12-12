import Redis from "ioredis";

// Singleton variable to hold the Redis client instance
let redisClient: Redis | null = null;

/**
 * Get or create the Redis client singleton
 * @returns Redis client instance
 */
export const getRedisClient = (): Redis => {
  // If client already exists, return it
  if (redisClient) return redisClient;

  const redisConfig = {
    host: process.env.REDIS_HOST || "localhost",
    port: Number(process.env.REDIS_PORT) || 6379,
  };

  // Create new client
  redisClient = new Redis(redisConfig);

  // Add error handling (critical for production). Keep the client: ioredis
  // reconnects by itself, and replacing it would leave the old one connected too
  redisClient.on("error", (err) => {
    console.error("Redis Client Error:", err);
  });

  // Graceful shutdown (Nuxt 3 hook)
  process.on("exit", () => {
    if (redisClient) redisClient.quit();
  });

  return redisClient;
};

// Helper function to close the client (for testing/dev)
export const closeRedisClient = async () => {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
};
