/**
 * OWNER: issue #4 (admin dashboard: costs, margin, list price).
 *
 * Activity first (#37): negotiations in progress and sales, refreshed live.
 * The demo starts and ends on what is happening; pricing rules are set once,
 * so they sit below.
 *
 * Per product: production cost, shipping cost, minimum margin, list price,
 * and the floor. Merchant only: this is the one page where costs are shown.
 * The report page next door (./report) and its run-now button belong to #3.
 * Known limit: no authentication in the hackathon scope.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { listAdminProducts } from "@/features/admin";
import { Activity } from "@/features/admin/ActivityPanel";
import { loadAdminActivity } from "@/features/admin/activity";
import { PricingTable } from "@/features/admin/PricingTable";
import styles from "@/features/admin/PricingTable.module.css";

// Costs are read from the database at every request, never at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Merchant · Arctic Express" };

export default async function AdminPage() {
  const products = await listAdminProducts();
  const activity = loadAdminActivity();
  return (
    <main className={styles.page}>
      <header className={styles.bar}>
        <div className={styles.brand}>
          Arctic Express<span>Merchant</span>
        </div>
        <nav className={styles.nav} aria-label="Admin">
          <Link href="/admin" aria-current="page">
            Today
          </Link>
          <a href="#pricing-rules">Pricing rules</a>
          <Link href="/admin/report">Daily report</Link>
        </nav>
      </header>

      <section className={styles.intro}>
        <div>
          <h1 className={styles.title}>Today</h1>
          <p className={styles.lede}>
            Every negotiation and every sale, as it happens. <strong>No price here is below your floor.</strong>
          </p>
        </div>
        <Link href="/admin/report" className={styles.reportLink}>
          Open the daily report
        </Link>
      </section>

      <Activity initial={activity} />

      <section id="pricing-rules" className={styles.rulesIntro}>
        <h2 className={styles.rulesTitle}>Pricing rules</h2>
        <p className={styles.lede}>
          Floor = production cost + shipping cost + minimum margin.{" "}
          <strong>The agent can never sell below this, whatever the conversation.</strong>
        </p>
      </section>

      <PricingTable products={products} />

      <p className={styles.footnote}>
        Amounts in euros, per unit. The floor is checked by the server on every offer and on every automatic
        price change; it is never shown to buyers or to the agent.
      </p>
    </main>
  );
}
