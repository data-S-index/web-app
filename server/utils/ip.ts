import { BlockList, isIP } from "node:net";

// Cloudflare's published ranges: https://www.cloudflare.com/ips/
// If Cloudflare adds a range that is missing here, visitors arriving through it
// share one rate limit per Cloudflare address until it is added.
const CLOUDFLARE_IPV4 = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];
const CLOUDFLARE_IPV6 = [
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];

const cloudflare = new BlockList();

for (const [ranges, family] of [
  [CLOUDFLARE_IPV4, "ipv4"],
  [CLOUDFLARE_IPV6, "ipv6"],
] as const) {
  for (const range of ranges) {
    const [network, prefix] = range.split("/");
    cloudflare.addSubnet(network!, Number(prefix), family);
  }
}

function isCloudflare(ip: string): boolean {
  const version = isIP(ip);

  return version !== 0 && cloudflare.check(ip, version === 6 ? "ipv6" : "ipv4");
}

/**
 * Get the client's IP address. Rate limits depend on this, so it must not
 * return a value the client can choose.
 *
 * Requests arrive through Cloudflare, then kamal-proxy. kamal-proxy appends the
 * address that connected to it to X-Forwarded-For, so only the last entry can
 * be trusted; earlier ones may come from the client. CF-Connecting-IP is
 * trusted only when that last entry is Cloudflare, since anyone reaching the
 * server directly can set it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getClientIp(event: any): string {
  const { headers, socket } = event.node.req;

  const forwardedFor = String(headers["x-forwarded-for"] ?? "");
  const lastHop = forwardedFor.split(",").at(-1)!.trim();
  const peer = (lastHop || socket?.remoteAddress || "").replace(
    /^::ffff:(?=\d+\.)/i,
    "",
  );

  const visitor = String(headers["cf-connecting-ip"] ?? "").trim();

  if (isCloudflare(peer) && isIP(visitor)) return visitor;

  return peer || "unknown";
}
