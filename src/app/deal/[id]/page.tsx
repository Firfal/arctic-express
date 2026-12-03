import { notFound } from "next/navigation";
import { readDealReceipt } from "@/features/deal-receipt";
import { PollForPayment, SimulatePayment } from "./payment-controls";
import styles from "./receipt.module.css";

export const dynamic = "force-dynamic";

const euros = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const percent = new Intl.NumberFormat("en-IE", { style: "percent", maximumFractionDigits: 1 });
const timestamp = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Helsinki",
});

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const receipt = readDealReceipt(id);
  if (!receipt) notFound();

  const paid = receipt.status === "paid";
  const simulated = id.startsWith("deal_sim_");
  const showSimulationButton = simulated && !paid && process.env.DEMO_MODE === "1";

  return (
    <main className={styles.viewport}>
      {!paid && <PollForPayment />}
      <article className={styles.receipt} aria-labelledby="receipt-title">
        <header className={styles.header}>
          <div className={styles.brand}>{receipt.storeName}</div>
          <div role="status">
            <span className={styles.badge} data-paid={paid}>{paid ? "Paid" : "Pending"}</span>
            <h1 id="receipt-title">{paid ? "Payment confirmed" : "Awaiting payment"}</h1>
            {receipt.paidAt && (
              <time dateTime={receipt.paidAt}>{timestamp.format(new Date(receipt.paidAt))} Helsinki time</time>
            )}
          </div>
        </header>

        <section className={styles.details} aria-labelledby="receipt-product">
          <h2 id="receipt-product">{receipt.productName}</h2>
          <p>Quantity {receipt.quantity}</p>
          <dl className={styles.prices}>
            <div>
              <dt>List price</dt>
              <dd>{euros.format(receipt.listTotalCents / 100)}</dd>
            </div>
            <div className={styles.agreed}>
              <dt>Agreed price</dt>
              <dd>{euros.format(receipt.agreedTotalCents / 100)}</dd>
            </div>
            <div className={styles.savings}>
              <dt>You save</dt>
              <dd>{euros.format(receipt.savingsCents / 100)} <span>({percent.format(receipt.savingsPercent)})</span></dd>
            </div>
          </dl>
        </section>

        <footer className={styles.footer}>
          <span>{simulated ? "Demo simulation · Test webhook" : "Creem payment status"}</span>
          {showSimulationButton && <SimulatePayment dealId={id} />}
        </footer>
      </article>
    </main>
  );
}
