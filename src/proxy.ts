import { createHash, timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";

const credentialsDigest = (credentials: string | Buffer) =>
  createHash("sha256").update(credentials).digest();

export function proxy(request: NextRequest): NextResponse {
  const password = process.env.ADMIN_PASSWORD;
  const headers = { "Cache-Control": "no-store" };
  if (!password) {
    if (process.env.NODE_ENV === "development" || process.env.DEMO_MODE === "1") {
      return NextResponse.next();
    }
    return new NextResponse("Merchant access is unavailable.", { status: 503, headers });
  }

  const credentials = /^Basic ([a-z0-9+/]+={0,2})$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!credentials || !timingSafeEqual(
    credentialsDigest(Buffer.from(credentials, "base64")),
    credentialsDigest(`admin:${password}`),
  )) {
    return new NextResponse("Merchant authentication required.", {
      status: 401,
      headers: { ...headers, "WWW-Authenticate": 'Basic realm="Arctic Express", charset="UTF-8"' },
    });
  }

  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (request.method !== "GET" && request.method !== "HEAD" &&
      (fetchSite === "cross-site" || fetchSite === "same-site")) {
    return new NextResponse("Cross-site merchant writes are forbidden.", { status: 403, headers });
  }

  return NextResponse.next({ headers });
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*", "/api/pricing/:path*", "/api/onboarding"],
};
