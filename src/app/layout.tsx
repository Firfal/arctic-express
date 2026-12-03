/**
 * OWNER: issue #11 (foundation). Root layout, shared by every page.
 * Keep it bare: each area styles itself inside its own folder.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Arctic Express",
  description: "A pricing layer for online stores: daily market pricing and open negotiation.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
