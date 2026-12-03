import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Code that talks to the model or to a buyer must never see the merchant's costs.
// It gets a verdict from `@/lib/pricing/guard` and nothing else. See docs/CONTRACT.md.
const buyerFacing = [
  "src/features/negotiation/**",
  "src/features/widget/**",
  "src/features/agent-access/**",
  "src/features/checkout/**",
  "src/app/api/negotiations/**",
  "src/app/api/mcp/**",
  "src/app/api/creem/**",
  "src/app/store/**",
  "src/features/live/**",
  "src/app/live/**",
  "src/app/api/live/**",
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: buyerFacing,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/lib/pricing/floor",
                "**/lib/pricing/rules",
                "**/lib/admin-contract",
                "**/lib/db/seed", // DEMO_PRODUCTS holds every demo cost
                "**/features/admin", // returns floorCents
                "**/features/admin/**",
                "**/app/api/admin/**", // admin routes return costs and margins
              ],
              message:
                "Buyer-facing code never reads costs or the floor. Use judgeOffer from @/lib/pricing/guard (accepted/refused only).",
            },
            {
              // Sibling shortcut from another feature folder: "../admin", "../admin/money".
              regex: "(^|/)\\.\\./admin(/|$)",
              message:
                "Buyer-facing code never reads costs or the floor. Use judgeOffer from @/lib/pricing/guard (accepted/refused only).",
            },
          ],
        },
      ],
      // no-restricted-imports does not see import("…") or require("…"): same list here.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(ImportExpression > Literal, CallExpression[callee.name='require'] > Literal)[value=/lib\\/pricing\\/(floor|rules)|lib\\/admin-contract|lib\\/db\\/seed|features\\/admin|\\.\\.\\/admin(\\/|$)/]",
          message:
            "Buyer-facing code never reads costs or the floor, not through a dynamic import either. Use judgeOffer from @/lib/pricing/guard.",
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "data/**", "pitch/**"]),
]);

export default eslintConfig;
