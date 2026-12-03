import { describe, expect, it } from "vitest";
import { decideMerchantAccess, isMerchantPath, type MerchantAuthEnv } from "@/lib/merchant-auth";

const basic = (pair: string) => `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
const PROD: MerchantAuthEnv = { ADMIN_PASSWORD: "s3cret", NODE_ENV: "production" };

function decide(path: string, authorization: string | null = null, env: MerchantAuthEnv = PROD, method = "GET") {
  return decideMerchantAccess({ path, method, authorization, env });
}

describe("which paths are the merchant side", () => {
  it.each([
    "/admin",
    "/admin/",
    "/admin/overview",
    "/admin/report/",
    "/api/admin",
    "/api/admin/",
    "/api/admin/products",
    "/api/admin/products/prod_demo_down_parka",
    "/api/pricing",
    "/api/pricing/run",
    "/api/pricing/report/",
    "/API/admin",
    "/Api/Admin/products",
    "/ADMIN/overview",
    "/api%2Fadmin/products",
    "/api%2fpricing%2Frun",
    "/api%252Fadmin/products",
    "/%61dmin",
    "//admin",
    "/api//admin/products",
    "/api\\admin/products",
  ])("guards %s", (path) => {
    expect(isMerchantPath(path)).toBe(true);
    expect(decide(path)).toBe("unauthorized");
  });

  it.each([
    "/",
    "/administrator",
    "/admins",
    "/admin-tools",
    "/api/administrator",
    "/api/admin2/products",
    "/api/pricingx",
    "/store",
    "/store/admin",
    "/live",
    "/api/live",
    "/api/negotiations",
    "/api/negotiations/neg_1/messages",
    "/api/products",
    "/api/mcp",
    "/api/creem/webhook",
    "/api/health",
    "/widget/widget.js",
    "/_next/static/chunks/admin.js",
    "/deal/admin",
    "/%E0%A4%A",
  ])("leaves %s alone, with or without a password", (path) => {
    expect(isMerchantPath(path)).toBe(false);
    expect(decide(path)).toBe("allow");
    expect(decide(path, null, { NODE_ENV: "production" })).toBe("allow");
  });
});

describe("with ADMIN_PASSWORD set", () => {
  it("lets the right credentials in, default user merchant", () => {
    expect(decide("/api/admin/products", basic("merchant:s3cret"))).toBe("allow");
    expect(decide("/admin", basic("merchant:s3cret"))).toBe("allow");
    expect(decide("/api/admin/products", "basic   " + basic("merchant:s3cret").slice(6))).toBe("allow");
  });

  it("uses ADMIN_USER when given", () => {
    const env = { ...PROD, ADMIN_USER: "luc" };
    expect(decide("/admin", basic("luc:s3cret"), env)).toBe("allow");
    expect(decide("/admin", basic("merchant:s3cret"), env)).toBe("unauthorized");
  });

  it("accepts a user name containing a colon, and a password containing one", () => {
    const env = { ...PROD, ADMIN_USER: "shop:owner" };
    expect(decide("/admin", basic("shop:owner:s3cret"), env)).toBe("allow");
    expect(decide("/admin", basic("shop:s3cret"), env)).toBe("unauthorized");
    expect(decide("/admin", basic("merchant:a:b"), { ...PROD, ADMIN_PASSWORD: "a:b" })).toBe("allow");
  });

  it.each([
    ["no header", null],
    ["empty header", ""],
    ["wrong password", basic("merchant:nope")],
    ["wrong user", basic("admin:s3cret")],
    ["empty password", basic("merchant:")],
    ["password only", basic(":s3cret")],
    ["no colon", basic("merchants3cret")],
    ["prefix of the password", basic("merchant:s3cre")],
    ["longer than the password", basic("merchant:s3cretx")],
    ["scheme only", "Basic"],
    ["scheme and space", "Basic "],
    ["not base64", "Basic !!!not-base64!!!"],
    ["raw pair, not encoded", "Basic merchant:s3cret"],
    ["two tokens", `${basic("merchant:s3cret")} extra`],
    ["bearer", "Bearer s3cret"],
    ["bearer with the right pair", `Bearer ${Buffer.from("merchant:s3cret").toString("base64")}`],
  ])("refuses: %s", (_name, header) => {
    expect(decide("/api/admin/products", header)).toBe("unauthorized");
  });

  it("guards every method the same way", () => {
    for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      expect(decide("/api/admin/products/p1", null, PROD, method)).toBe("unauthorized");
      expect(decide("/api/admin/products/p1", basic("merchant:s3cret"), PROD, method)).toBe("allow");
    }
  });

  it("requires the login outside production too", () => {
    const env = { ADMIN_PASSWORD: "s3cret", NODE_ENV: "development" };
    expect(decide("/api/pricing/run", null, env, "POST")).toBe("unauthorized");
    expect(decide("/api/pricing/run", basic("merchant:s3cret"), env, "POST")).toBe("allow");
  });
});

describe("without ADMIN_PASSWORD", () => {
  it("is disabled in production (fail closed), whatever the caller sends", () => {
    for (const env of [{ NODE_ENV: "production" }, { NODE_ENV: "production", ADMIN_PASSWORD: "" }]) {
      expect(decide("/api/admin/products", null, env)).toBe("disabled");
      expect(decide("/admin", basic("merchant:"), env)).toBe("disabled");
      expect(decide("/api/pricing/run", basic("merchant:anything"), env, "POST")).toBe("disabled");
    }
  });

  it("is open outside production, flagged so the caller can warn", () => {
    expect(decide("/api/admin/products", null, { NODE_ENV: "development" })).toBe("open");
    expect(decide("/admin", null, { NODE_ENV: "test" })).toBe("open");
    expect(decide("/admin", null, {})).toBe("open");
  });
});
