import { Keenable, type Page } from "keenable";

export function createKeenable(): Keenable {
  return new Keenable({
    baseUrl: process.env.KEENABLE_API_BASE?.trim().replace(/\/v1\/?$/, "") || undefined,
    clientSource: "Arctic Express",
    defaultHeaders: { "X-Keenable-Title": "Arctic Express" },
    maxRetries: 0,
    timeoutMs: 5500,
  });
}

/** Only URLs sent to Keenable. We never request untrusted addresses directly. */
export function sourceUrl(raw: string, base?: string): string | null {
  try {
    const url = new URL(raw, base);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_|gclid$|fbclid$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return null;
  }
}

export function sellerName(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

export function urlKey(url: string): string {
  const { pathname, search } = new URL(url);
  return sellerName(url) + pathname.replace(/\/$/, "") + search;
}

export async function fetchPages(client: Keenable, urls: string[], forceLive = false): Promise<Map<string, Page>> {
  if (!urls.length) return new Map();
  try {
    const { results } = await client.fetch(urls, {
      maxChars: 16_000,
      ...(forceLive ? { maxAgeHours: 0 } : {}),
    });
    const pages = new Map<string, Page>();
    for (const page of results) {
      const url = sourceUrl(page.url);
      if (url && !page.error && page.content) pages.set(urlKey(url), page);
    }
    return pages;
  } catch {
    return new Map();
  }
}
