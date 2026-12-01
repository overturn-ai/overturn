import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * The review webhook URL is set by any project member and then fetched by the server, so it is
 * a server-side request forgery primitive: without this it can reach Railway's internal network,
 * localhost, or the cloud metadata endpoint, and `postDetailed` hands back the first 200
 * characters of the answer.
 *
 * Checked against the resolved address, not the hostname, because a public name can resolve to
 * a private one. Re-checked at send time rather than only at save time, because DNS changes.
 */

/** Private, loopback, link-local and other ranges a webhook has no business reaching. */
function isBlockedV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p as [number, number, number, number];
  if (a === 0) return true; // this network
  if (a === 10) return true; // private
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local, incl. 169.254.169.254 metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 192 && b === 0) return true; // IETF protocol assignments
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

function isBlockedV6(ip: string): boolean {
  const s = ip.toLowerCase().split("%")[0] ?? "";
  if (s === "::" || s === "::1") return true; // unspecified, loopback
  if (s.startsWith("fe80")) return true; // link-local
  if (s.startsWith("fc") || s.startsWith("fd")) return true; // unique local
  if (s.startsWith("ff")) return true; // multicast
  // IPv4-mapped (::ffff:10.0.0.1) and IPv4-compatible
  const mapped = /^::(ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped?.[2]) return isBlockedV4(mapped[2]);
  return false;
}

export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return isBlockedV4(ip);
  if (kind === 6) return isBlockedV6(ip);
  return true;
}

export interface WebhookUrlCheck {
  ok: boolean;
  reason?: string;
}

/**
 * Whether this URL may be fetched. `allowPrivate` exists only for the test suite and local
 * development, where the webhook under test is a loopback server.
 */
export async function checkWebhookUrl(raw: string, allowPrivate = false): Promise<WebhookUrlCheck> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "not a URL" };
  }
  if (url.protocol !== "https:" && !allowPrivate)
    return { ok: false, reason: "the webhook URL must be https" };
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return { ok: false, reason: `unsupported scheme ${url.protocol}` };
  if (allowPrivate) return { ok: true };

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    return isBlockedAddress(host)
      ? { ok: false, reason: "that address is not reachable from here" }
      : { ok: true };
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    return { ok: false, reason: "that host does not resolve" };
  }
  if (addresses.length === 0) return { ok: false, reason: "that host does not resolve" };
  for (const { address } of addresses) {
    if (isBlockedAddress(address)) return { ok: false, reason: "that address is not reachable from here" };
  }
  return { ok: true };
}
