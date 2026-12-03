import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REQUESTS_PER_MINUTE = 120;
const STARTS_PER_HOUR = 10;
const MAX_IP_BUCKETS = 4096;

interface IpWindow {
  requests: number;
  requestsUntil: number;
  starts: number;
  startsUntil: number;
}

// App Router may load each route in a separate module. Share limits across all
// routes and hot reloads in the demo's single Node process.
const widgetGlobals = globalThis as typeof globalThis & {
  __arcticWidgetLimits?: { addresses: Map<string, IpWindow>; pruneAt: number };
};
const limits = (widgetGlobals.__arcticWidgetLimits ??= { addresses: new Map(), pruneAt: 0 });

export function rateLimitWidget(request: Request, creating = false): Response | null {
  const now = Date.now();
  if (now >= limits.pruneAt) {
    for (const [ip, entry] of limits.addresses) {
      if (Math.max(entry.requestsUntil, entry.startsUntil) <= now) limits.addresses.delete(ip);
    }
    limits.pruneAt = now + MINUTE;
  }

  // AWS runs Next on loopback behind Caddy, which sets X-Forwarded-For.
  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
  const address = isIP(forwardedIp) ? forwardedIp : "unknown";
  let entry = limits.addresses.get(address);
  if (!entry) {
    if (limits.addresses.size >= MAX_IP_BUCKETS) return limited("Chat is busy. Try again shortly.");
    entry = { requests: 0, requestsUntil: 0, starts: 0, startsUntil: 0 };
    limits.addresses.set(address, entry);
  }
  if (now >= entry.requestsUntil) {
    entry.requests = 0;
    entry.requestsUntil = now + MINUTE;
  }
  if (entry.requests >= REQUESTS_PER_MINUTE) return limited("Chat request limit reached. Try again in a minute.");
  entry.requests++;

  if (creating) {
    if (now >= entry.startsUntil) {
      entry.starts = 0;
      entry.startsUntil = now + HOUR;
    }
    if (entry.starts >= STARTS_PER_HOUR) return limited("New chat limit reached. Try again later.");
    entry.starts++;
  }
  return null;
}

function limited(message: string): Response {
  return jsonError(429, "rate_limited", message);
}

function tokenDigest(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

export function issueWidgetToken(negotiationId: string, db = getDb()): string {
  const token = randomBytes(16).toString("base64url");
  const { changes } = db.prepare("UPDATE negotiations SET http_token_digest = ? WHERE id = ? AND http_token_digest IS NULL")
    .run(tokenDigest(token), negotiationId);
  if (changes !== 1) throw new Error("Unable to issue a negotiation token.");
  return token;
}

export function authenticateWidget(request: Request, negotiationId: string): Response | null {
  const token = request.headers.get("x-negotiation-token");
  if (token && /^[A-Za-z0-9_-]{22}$/.test(token)) {
    const row = getDb().prepare("SELECT http_token_digest AS digest FROM negotiations WHERE id = ?")
      .get(negotiationId) as { digest: Buffer | null } | undefined;
    if (row?.digest && timingSafeEqual(tokenDigest(token), row.digest)) return null;
  }
  return jsonError(404, "not_found", "Unknown negotiation.");
}
