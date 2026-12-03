/**
 * OWNER: issue #4 follow-up (merchant overview dashboard, design v3).
 * The pricing rules editor stays at /admin; the daily report at /admin/report (#3).
 * Data is read from the database at every request (./load.ts); parts with no
 * data yet fall back to the sample in ./data.ts (FAKES.md).
 */
import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { loadOverview } from "@/features/admin/overview/load";
import { Overview } from "@/features/admin/overview/Overview";

export const dynamic = "force-dynamic";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", adjustFontFallback: false });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", adjustFontFallback: false });

export async function generateMetadata(): Promise<Metadata> {
  return { title: `Overview · ${loadOverview().storeName}` };
}

export default function OverviewPage() {
  return <Overview fontClassName={`${inter.variable} ${mono.variable}`} data={loadOverview()} />;
}
