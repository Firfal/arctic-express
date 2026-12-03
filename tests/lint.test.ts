import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const eslint = new ESLint({ cwd: ROOT });

async function ruleIds(filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath: join(ROOT, filePath) });
  return result!.messages.map((m) => m.ruleId);
}

const SECRET_MODULES = [
  "@/lib/pricing/floor",
  "@/lib/pricing/rules",
  "@/lib/admin-contract",
  "@/lib/db/seed",
  "@/features/admin",
  "../../lib/pricing/floor",
];

describe("buyer-facing code cannot reach the costs through a dynamic import or require", () => {
  it.each(SECRET_MODULES)("blocks import(%j)", async (spec) => {
    const ids = await ruleIds("src/features/negotiation/probe.ts", `export const y = () => import("${spec}");\n`);
    expect(ids).toContain("no-restricted-syntax");
  });

  it.each(SECRET_MODULES)("blocks require(%j)", async (spec) => {
    const ids = await ruleIds("src/features/checkout/probe.ts", `export const y = () => require("${spec}");\n`);
    expect(ids).toContain("no-restricted-syntax");
  });

  it("allows a dynamic import of the guard and of another feature", async () => {
    const code =
      'export const a = () => import("@/lib/pricing/guard");\nexport const b = () => import("@/features/checkout");\n';
    expect(await ruleIds("src/features/negotiation/probe.ts", code)).not.toContain("no-restricted-syntax");
  });

  it("does not restrict the admin folder", async () => {
    const ids = await ruleIds("src/features/admin/probe.ts", 'export const y = () => import("@/lib/pricing/floor");\n');
    expect(ids).not.toContain("no-restricted-syntax");
  });
});
