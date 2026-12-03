/**
 * OWNER: issue #4 follow-up (merchant overview dashboard, design v3).
 * The pricing rules editor stays at /admin; the daily report at /admin/report (#3).
 */
import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Overview } from "@/features/admin/overview/Overview";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", adjustFontFallback: false });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", adjustFontFallback: false });

export const metadata: Metadata = { title: "Overview · Aurora Outfitters" };

export default function OverviewPage() {
  return <Overview fontClassName={`${inter.variable} ${mono.variable}`} />;
}
