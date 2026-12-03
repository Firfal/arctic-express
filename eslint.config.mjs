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
              group: ["**/lib/pricing/floor", "**/lib/pricing/rules", "**/lib/admin-contract"],
              message:
                "Buyer-facing code never reads costs or the floor. Use judgeOffer from @/lib/pricing/guard (accepted/refused only).",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "data/**"]),
]);

export default eslintConfig;
