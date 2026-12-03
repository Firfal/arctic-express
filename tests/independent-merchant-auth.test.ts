import { describe, expect, it } from "vitest";
import { decideMerchantAccess, isMerchantPath, type MerchantAuthEnv } from "@/lib/merchant-auth";

/**
 * Independent security review of PR #50 (branch `merchant-auth`).
 *
 * VERDICT: no defect found. The merchant login holds up.
 *
 * This file is an adversarial *regression* suite, not a list of defects: the task
 * says to name real defects `DEFECT:`, and the review found none to name. Every
 * assertion below encodes a bypass that was tried — statically and live against a
 * built `next start` on a real port — and that the rule correctly denied. They
 * exist so a future change that reopens one of these doors fails here.
 *
 * Live run (ADMIN_PASSWORD=testpw, NODE_ENV=production): all guarded paths 401
 * without creds, 200 with `merchant:testpw`; every buyer surface answered without
 * creds. CVE-2025-29927 (`x-middleware-subrequest`) is closed on Next 16.5.0.
 * Path/encoding tricks, method-override headers, X-Forwarded-*, `.rsc`/`?_rsc=`/
 * `_next/data`, HEAD/OPTIONS, URL creds, lower-case `basic`, wrong-user, a 1 MB
 * Authorization header, and a wrong-user-vs-wrong-password timing probe (200 reqs
 * each, ~0.05 ms apart) all failed to reach merchant data. No `use server` action
 * exists in the repo, so there is no cross-route server-action to smuggle onto an
 * unguarded path. Market briefs and the live feed carry no floor/cost/margin, and
 * no seeded floor value is baked into any client bundle.
 *
 * Caveat (out of PR scope, not a defect): `/api/onboarding` stays reachable without
 * a login and runs Keenable research on an attacker-supplied URL. The PR guards
 * /admin + pricing only, as designed; onboarding leaks no merchant secret.
 */

const basic = (pair: string) => `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
const PROD: MerchantAuthEnv = { ADMIN_PASSWORD: "testpw", NODE_ENV: "production" };
const decide = (path: string, auth: string | null = null, env: MerchantAuthEnv = PROD, method = "GET") =>
  decideMerchantAccess({ path, method, authorization: auth, env });

describe("independent review: confirmed-closed bypasses (all must stay denied)", () => {
  it("decodes and folds obfuscated merchant paths to a guarded verdict", () => {
    for (const p of [
      "/api/admin/products",
      "//admin",
      "/api//admin/products",
      "/api%2Fadmin/products",
      "/api%2fpricing%2frun",
      "/api%252Fadmin/products",
      "/%61dmin",
      "/api\\admin/products",
      "/API/ADMIN/products",
      "/api/admin/products;x=1",
    ]) {
      expect(isMerchantPath(p)).toBe(true);
      expect(decide(p)).toBe("unauthorized");
    }
  });

  it("never short-circuits to allow on a wrong credential, however malformed", () => {
    for (const h of [
      null,
      "",
      basic("root:testpw"), // correct password, wrong user
      basic("merchant:nope"),
      basic("merchant:testp"),
      basic("merchant:testpwx"),
      "Basic " + "A".repeat(100_000), // oversized junk token
      "basic " + Buffer.from("merchant:testpw").toString("base64").slice(0, -2) + "==", // mangled b64 padding
      "Bearer " + Buffer.from("merchant:testpw").toString("base64"),
    ]) {
      expect(decide("/api/admin/products", h)).toBe("unauthorized");
    }
  });

  it("accepts only the exact pair, case-insensitive on the scheme", () => {
    expect(decide("/api/admin/products", basic("merchant:testpw"))).toBe("allow");
    expect(decide("/api/admin/products", "basic " + basic("merchant:testpw").slice(6))).toBe("allow");
  });

  it("guards every method the same, including HEAD and OPTIONS on a write route", () => {
    for (const m of ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
      expect(decide("/api/pricing/run", null, PROD, m)).toBe("unauthorized");
    }
  });

  it("fails closed in production with no password, open only off production", () => {
    expect(decide("/api/admin/products", basic("merchant:testpw"), { NODE_ENV: "production" })).toBe("disabled");
    expect(decide("/api/admin/products", null, { NODE_ENV: "development" })).toBe("open");
  });

  it("leaves buyer surfaces alone", () => {
    for (const p of ["/store", "/live", "/api/live", "/api/negotiations", "/api/products", "/api/mcp", "/api/creem/webhook", "/api/health", "/api/market-briefs/prod_demo_down_parka", "/api/onboarding"]) {
      expect(isMerchantPath(p)).toBe(false);
      expect(decide(p)).toBe("allow");
    }
  });
});
