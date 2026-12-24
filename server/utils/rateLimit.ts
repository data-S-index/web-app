import { getClientIp } from "./ip";
import { getRedisClient } from "./redis";

export interface RateLimitOptions {
  /**
   * Maximum number of requests allowed
   */
  maxRequests: number;
  /**
   * Time window in seconds
   */
  windowSeconds: number;
  /**
   * Optional prefix for the Redis key
   */
  keyPrefix?: string;
}

export interface RateLimitResult {
  /**
   * Whether the request is allowed
   */
  allowed: boolean;
  /**
   * Number of requests remaining in the current window
   */
  remaining: number;
  /**
   * Time when the rate limit window resets (Unix timestamp in seconds)
   */
  resetAt: number;
}

// While Redis is down, ioredis keeps retrying a command for several seconds
const REDIS_TIMEOUT_MS = 3000;

// Checks and counts a request in one step. Redis runs a script without letting
// other commands in between, so requests arriving together can't all read the
// count before any of them adds to it. The window starts at the first request and
// later ones don't extend it, or steady clients would never get a new window.
// Returns [allowed, count, ttl].
const RATE_LIMIT_SCRIPT = `
local count = tonumber(redis.call("GET", KEYS[1]) or "0")

if count >= tonumber(ARGV[1]) then
  return { 0, count, redis.call("TTL", KEYS[1]) }
end

count = redis.call("INCR", KEYS[1])
local ttl = redis.call("TTL", KEYS[1])

if ttl < 0 then
  redis.call("EXPIRE", KEYS[1], ARGV[2])
  ttl = tonumber(ARGV[2])
end

return { 1, count, ttl }
`;

/**
 * Check and enforce rate limiting using Redis
 * @param identifier - Unique identifier for rate limiting (e.g., IP address, user ID)
 * @param options - Rate limiting configuration
 * @returns Rate limit result
 * @throws a 503 when Redis can't be reached
 */
export async function checkRateLimit(
  identifier: string,
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  const redis = getRedisClient();
  const key = `${options.keyPrefix || "ratelimit"}:${identifier}`;
  const { windowSeconds, maxRequests } = options;

  let result: [number, number, number];
  let timer: NodeJS.Timeout | undefined;

  try {
    result = (await Promise.race([
      redis.eval(RATE_LIMIT_SCRIPT, 1, key, maxRequests, windowSeconds),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Redis did not respond in time")),
          REDIS_TIMEOUT_MS,
        );
      }),
    ])) as [number, number, number];
  } catch (error) {
    // Refuse rather than let requests through uncounted: this limit is what
    // stops password guessing
    console.error("Rate limit check failed:", error);

    throw createError({
      statusCode: 503,
      statusMessage:
        "This service is temporarily unavailable. Please try again in a few minutes.",
    });
  } finally {
    clearTimeout(timer);
  }

  const [allowed, count, ttl] = result;

  const resetAt =
    Math.floor(Date.now() / 1000) + (ttl > 0 ? ttl : windowSeconds);

  if (!allowed) {
    return { allowed: false, remaining: 0, resetAt };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - count),
    resetAt,
  };
}

/**
 * Get client identifier for rate limiting
 * Prioritizes user ID if available, otherwise falls back to IP address
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getRateLimitIdentifier(event: any): Promise<string> {
  // Try to get user ID from session first
  try {
    const session = await getUserSession(event);
    if (session?.user?.id) {
      return `user:${session.user.id}`;
    }
  } catch {
    // Session might not exist, continue to IP-based identification
  }

  return getClientIp(event);
}
