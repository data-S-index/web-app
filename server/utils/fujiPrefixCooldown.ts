import { getRedisClient } from "./redis";

// Shortest time between two claims for the same DOI prefix. A dataset takes about
// this long to score, so one worker rarely waits, while several workers can't all
// be sent to the same site at once.
const PREFIX_COOLDOWN_MS = 15_000;

// While Redis is down, ioredis keeps retrying a command for several seconds
const REDIS_TIMEOUT_MS = 3000;

// Starts the cooldown of the first prefix that isn't already cooling down. Redis
// runs a script without letting other commands in between, so two workers can't
// both be given the same prefix.
// Returns [position of the prefix, 0], or [0, ms until the next one is free].
const RESERVE_SCRIPT = `
local wait = tonumber(ARGV[1])

for i, key in ipairs(KEYS) do
  if redis.call("SET", key, "1", "NX", "PX", ARGV[1]) then
    return { i, 0 }
  end
  wait = math.min(wait, math.max(redis.call("PTTL", key), 1))
end

return { 0, wait }
`;

export type PrefixReservation =
  { prefix: string } | { prefix: null; retryAfterMs: number };

/**
 * Reserve the first of these DOI prefixes that isn't cooling down, which starts
 * its cooldown.
 * @param prefixes - At least one prefix, in order of preference
 * @throws when Redis can't be reached
 */
export async function reserveFujiPrefix(
  prefixes: string[],
): Promise<PrefixReservation> {
  let timer: NodeJS.Timeout | undefined;

  try {
    const [position, retryAfterMs] = (await Promise.race([
      getRedisClient().eval(
        RESERVE_SCRIPT,
        prefixes.length,
        ...prefixes.map((prefix) => `fuji:prefix-cooldown:${prefix}`),
        PREFIX_COOLDOWN_MS,
      ),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Redis did not respond in time")),
          REDIS_TIMEOUT_MS,
        );
      }),
    ])) as [number, number];

    return position > 0
      ? { prefix: prefixes[position - 1]! }
      : { prefix: null, retryAfterMs };
  } finally {
    clearTimeout(timer);
  }
}
