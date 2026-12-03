import { randomBytes } from "node:crypto";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "../src/proxy";

afterEach(() => vi.unstubAllEnvs());

const request = (headers?: HeadersInit, method = "GET") =>
  new NextRequest("https://store.example/admin", { headers, method });

describe("merchant access", () => {
  it("covers merchant pages, data and writes and leaves the demo feed and store public", () => {
    const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });
    for (const url of ["/admin", "/admin/overview", "/admin/report", "/api/admin/activity",
      "/api/admin/products/p1", "/api/pricing/run", "/api/pricing/report", "/api/onboarding"]) {
      expect(matches(url)).toBe(true);
    }
    for (const url of ["/live", "/api/live", "/store", "/api/creem/webhook", "/api/mcp"]) {
      expect(matches(url)).toBe(false);
    }
  });

  it("challenges missing or wrong credentials and allows a signed-in merchant", () => {
    const password = randomBytes(16).toString("hex");
    const basic = (username: string) => `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
    vi.stubEnv("ADMIN_PASSWORD", password);
    vi.stubEnv("DEMO_MODE", "1");
    const denied = proxy(request());
    expect(denied.status).toBe(401);
    expect(denied.headers.get("WWW-Authenticate")).toMatch(/^Basic /);
    expect(proxy(request({ Authorization: basic("shopper") })).status).toBe(401);
    expect(proxy(request({ Authorization: basic("admin") })).headers.get("x-middleware-next")).toBe("1");
    expect(proxy(request({ Authorization: basic("admin"), "Sec-Fetch-Site": "cross-site" }, "POST")).status).toBe(403);
  });

  it("allows an unset password locally and in demo mode and fails closed in production", () => {
    vi.stubEnv("ADMIN_PASSWORD", undefined);
    vi.stubEnv("DEMO_MODE", undefined);
    vi.stubEnv("NODE_ENV", "production");
    expect(proxy(request()).status).toBe(503);
    vi.stubEnv("DEMO_MODE", "1");
    expect(proxy(request()).headers.get("x-middleware-next")).toBe("1");
    vi.stubEnv("DEMO_MODE", undefined);
    vi.stubEnv("NODE_ENV", "development");
    expect(proxy(request()).headers.get("x-middleware-next")).toBe("1");
  });
});
