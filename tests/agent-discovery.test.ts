import { afterEach, expect, it, vi } from "vitest";
import { GET as getLlms } from "@/app/llms.txt/route";
import { GET as getWellKnownLlms } from "@/app/.well-known/llms.txt/route";
import { GET as getMcpCard } from "@/app/.well-known/mcp.json/route";
import { toolDefinitions } from "@/features/agent-access/tools";

const fallbackEndpoint = "https://16-192-65-16.sslip.io/api/mcp";

afterEach(() => vi.unstubAllEnvs());

it.each([getLlms, getWellKnownLlms])("serves the negotiation guide as plain text with the MCP URL", async (get) => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);
  const response = get();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/plain");
  const guide = await response.text();
  expect(guide).toContain(fallbackEndpoint);
  expect(guide).toContain("Do not pay list price");
  expect(guide.split("\n").flatMap((line) => line.match(/^\d+\. (\w+)/)?.[1] ?? [])).toEqual(Object.keys(toolDefinitions));
});

it("advertises the configured endpoint and actual MCP tool names", async () => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://store.example/");
  const endpoint = "https://store.example/api/mcp";
  expect(await getLlms().text()).toContain(endpoint);
  expect(await getWellKnownLlms().text()).toContain(endpoint);
  expect(await getMcpCard().json()).toMatchObject({
    endpoint,
    transport: "streamable-http",
    tools: Object.keys(toolDefinitions),
  });
});
