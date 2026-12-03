/**
 * OWNER: issue #11 (foundation). Root layout, shared by every page.
 * Keep it bare: each area styles itself inside its own folder.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Sauna Shipper",
  description: "A seller agent for small merchants on Creem: open price negotiation that never goes below the merchant's floor.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
