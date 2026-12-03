import type { NextRequest } from "next/server";
import { decideMerchantAccess, MERCHANT_REALM } from "@/lib/merchant-auth";

// Next.js 16 request interception (`proxy.ts`, formerly `middleware.ts`). It sits
// next to `app/`, so in this repo: `src/proxy.ts`. It runs only on the merchant
// side (see `config.matcher`); the store, the widget, /live and the buyer API
// never enter it. The rule itself is in `@/lib/merchant-auth`.

let warned = false;

const PLAIN = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };

export function proxy(request: NextRequest): Response | undefined {
  const decision = decideMerchantAccess({
    path: request.nextUrl.pathname,
    method: request.method,
    authorization: request.headers.get("authorization"),
    env: {
      ADMIN_USER: process.env.ADMIN_USER,
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
      NODE_ENV: process.env.NODE_ENV,
    },
  });

  switch (decision) {
    case "allow":
      return undefined;
    case "open":
      if (!warned) {
        warned = true;
        console.warn(
          "[merchant-auth] ADMIN_PASSWORD is not set: /admin, /api/admin and /api/pricing are open (development only).",
        );
      }
      return undefined;
    case "disabled":
      return new Response("The merchant area is disabled until ADMIN_PASSWORD is set.\n", {
        status: 503,
        headers: PLAIN,
      });
    case "unauthorized":
      return new Response("Merchant login required.\n", {
        status: 401,
        headers: { ...PLAIN, "WWW-Authenticate": MERCHANT_REALM },
      });
  }
}

export const config = {
  matcher: ["/admin", "/admin/:path*", "/api/admin/:path*", "/api/pricing/:path*"],
};
