/** Allow only HTTPS URLs on Creem's checkout routes. */
export function isCreemCheckoutUrl(value: unknown): value is string {
  if (typeof value !== "string" || !/^https:\/\/[^\s\\]+$/i.test(value)) return false;
  const url = URL.parse(value);
  if (!url || url.username || url.password || url.port || url.search || url.hash) return false;
  if (url.hostname === "checkout.creem.io") return /^\/(?:test\/)?[a-z0-9_-]+\/?$/i.test(url.pathname);
  if (url.hostname !== "creem.io" && url.hostname !== "www.creem.io") return false;
  return /^\/(?:test\/)?checkout\/(?:[a-z0-9_-]+\/)?[a-z0-9_-]+\/?$/i.test(url.pathname);
}
