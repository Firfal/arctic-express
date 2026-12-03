/**
 * OWNER: issue #3. Display helpers for the report. Integer cents in, text out.
 * No floating point on money: euros and cents are split with integer division.
 */
import type { Cents } from "@/lib/contract";

/** 8900 -> "€89", 8950 -> "€89.50", 1234500 -> "€12,345". */
export function formatEuro(cents: Cents): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const euros = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rest = abs % 100;
  return rest === 0 ? `${sign}€${euros}` : `${sign}€${euros}.${rest.toString().padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-03T09:12:44.000Z" -> "3 Dec 2026, 09:12 UTC". Same text on server and browser. */
export function formatWhen(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}, ${hour}:${minute} UTC`;
}

/** The host of a source link, for display next to it. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}
