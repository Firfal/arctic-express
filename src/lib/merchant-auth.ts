import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Login in front of the merchant side: `/admin`, `/admin/*`, `/api/admin/*` and
 * `/api/pricing/*`. Pure decision, no server needed: `src/proxy.ts` calls it and
 * turns the verdict into a response. See docs/CONTRACT.md, "Merchant login".
 */

export type MerchantAuthEnv = {
  ADMIN_USER?: string;
  ADMIN_PASSWORD?: string;
  NODE_ENV?: string;
};

export type MerchantAuthInput = {
  /** URL path, as received (may still be percent-encoded). */
  path: string;
  /** Every method is treated the same: OPTIONS and HEAD need the login too. */
  method: string;
  /** The `Authorization` request header, or null. */
  authorization: string | null | undefined;
  env: MerchantAuthEnv;
};

/** `open` = no password configured outside production: let through, with a warning. */
export type MerchantAuthDecision = "allow" | "open" | "unauthorized" | "disabled";

export const MERCHANT_REALM = 'Basic realm="Merchant"';
export const DEFAULT_ADMIN_USER = "merchant";

const GUARDED = /^\/(admin|api\/admin|api\/pricing)(\/|$)/;

/**
 * True for the merchant paths. Deliberately wider than the router: case is
 * ignored, percent-encoding is decoded (twice, for `%252F`), backslashes and
 * repeated slashes are folded. Guarding a path that would be a 404 costs nothing;
 * missing one that the router accepts would open the floor.
 */
export function isMerchantPath(path: string): boolean {
  let p = path;
  for (let i = 0; i < 2; i++) {
    try {
      p = decodeURIComponent(p);
    } catch {
      break; // malformed escape: judge what we have
    }
  }
  p = p.replace(/\\/g, "/").replace(/\/+/g, "/").toLowerCase();
  if (!p.startsWith("/")) p = `/${p}`;
  return GUARDED.test(p);
}

function sameSecret(a: string, b: string): boolean {
  // Hash first: equal lengths for timingSafeEqual, and no length leak.
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

/** The `user:password` pair of a Basic header, or null when it is not one. */
function basicCredentials(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^basic +([A-Za-z0-9+/]+={0,2})$/i.exec(header.trim());
  const token = match?.[1];
  if (!token) return null;
  const decoded = Buffer.from(token, "base64").toString("utf8");
  return decoded.includes(":") ? decoded : null;
}

export function decideMerchantAccess(input: MerchantAuthInput): MerchantAuthDecision {
  if (!isMerchantPath(input.path)) return "allow";

  const password = input.env.ADMIN_PASSWORD ?? "";
  if (password === "") {
    // Fail closed where it matters: an unset or empty password never means "open" in production.
    return input.env.NODE_ENV === "production" ? "disabled" : "open";
  }

  const user = input.env.ADMIN_USER || DEFAULT_ADMIN_USER;
  const given = basicCredentials(input.authorization);
  // Compared as one string, so a user name containing a colon still works.
  if (given !== null && sameSecret(given, `${user}:${password}`)) return "allow";
  return "unauthorized";
}
