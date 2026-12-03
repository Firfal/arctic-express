/**
 * OWNER: issue #3 (daily pricing job, report and run-now button).
 *
 * The daily report: the latest run, what it decided per product and why (with
 * competitor prices and their sources), what buyers accepted in negotiations,
 * and the run history. Merchant only: the floor is shown here and nowhere a
 * buyer can reach. Known limit: no authentication in the hackathon scope.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { getReportView, type ProductDecision, type ProductDeals } from "@/features/daily-pricing";
import { formatEuro, formatWhen, hostOf } from "@/features/daily-pricing/format";
import styles from "@/features/daily-pricing/Report.module.css";
import { RunNowButton } from "@/features/daily-pricing/RunNowButton";

// Prices and runs are read from the database at every request, never at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Daily report · Arctic Express" };

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** Where each price sits between the lowest and the highest one shown, in percent of the line. */
function scale(decision: ProductDecision): (cents: number) => number {
  const values = [decision.oldPriceCents, decision.newPriceCents, ...decision.sources.map((s) => s.priceCents)];
  if (decision.floorCents !== null) values.push(decision.floorCents);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, 1);
  return (cents) => 6 + ((cents - low) * 88) / span;
}

function PriceLine({ decision }: { decision: ProductDecision }) {
  const at = scale(decision);
  const moved = decision.oldPriceCents !== decision.newPriceCents;
  return (
    <div className={styles.line} aria-hidden="true">
      <div className={styles.track}>
        {decision.floorCents !== null && (
          <div className={styles.floorZone} style={{ width: `${at(decision.floorCents)}%` }} />
        )}
        {decision.sources.map((source, index) => (
          <span key={index} className={styles.tick} style={{ left: `${at(source.priceCents)}%` }} />
        ))}
        {moved && <span className={styles.was} style={{ left: `${at(decision.oldPriceCents)}%` }} />}
        <span className={styles.now} style={{ left: `${at(decision.newPriceCents)}%` }} />
      </div>
      <p className={styles.legend}>
        {decision.floorCents !== null && (
          <span>
            <i className={styles.keyFloor} /> Floor {formatEuro(decision.floorCents)}
          </span>
        )}
        <span>
          <i className={styles.keyTick} /> Competitors
          {decision.marketMedianCents !== null && `, median ${formatEuro(decision.marketMedianCents)}`}
        </span>
        {moved && (
          <span>
            <i className={styles.keyWas} /> Was {formatEuro(decision.oldPriceCents)}
          </span>
        )}
        <span>
          <i className={styles.keyNow} /> Your price {formatEuro(decision.newPriceCents)}
        </span>
      </p>
    </div>
  );
}

function Decision({ decision }: { decision: ProductDecision }) {
  const moved = decision.oldPriceCents !== decision.newPriceCents;
  const hasMarket = decision.sources.length > 0;
  return (
    <article className={styles.decision}>
      <div className={styles.decisionHead}>
        <div>
          <h3 className={styles.product}>
            {decision.productName}
            {decision.floorHeld && <span className={styles.floorMark}>Floor held</span>}
          </h3>
          <p className={styles.reason}>{decision.reason}</p>
        </div>
        <p className={styles.prices}>
          {moved ? (
            <>
              <span className={styles.old}>
                <span className={styles.srOnly}>Old price </span>
                {formatEuro(decision.oldPriceCents)}
              </span>
              <span className={styles.new}>
                <span className={styles.srOnly}>New price </span>
                {formatEuro(decision.newPriceCents)}
              </span>
            </>
          ) : (
            <>
              <span className={styles.same}>{formatEuro(decision.newPriceCents)}</span>
              <span className={styles.unchanged}>Unchanged</span>
            </>
          )}
        </p>
      </div>

      {hasMarket ? (
        <>
          <PriceLine decision={decision} />
          <table className={styles.sources}>
            <thead>
              <tr>
                <th scope="col">Competitor</th>
                <th scope="col">Source</th>
                <th scope="col">Checked</th>
                <th scope="col" className={styles.num}>
                  Price
                </th>
              </tr>
            </thead>
            <tbody>
              {decision.sources.map((source, index) => (
                <tr key={index}>
                  <th scope="row">
                    {source.competitorName}
                    {source.title ? <span className={styles.offer}>{source.title}</span> : null}
                  </th>
                  <td>
                    <a href={source.sourceUrl} target="_blank" rel="noreferrer noopener">
                      {hostOf(source.sourceUrl)}
                    </a>
                  </td>
                  <td>{formatWhen(source.fetchedAt)}</td>
                  <td className={styles.num}>{formatEuro(source.priceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className={styles.noData}>No competitor price on record for this product in this run.</p>
      )}
    </article>
  );
}

function Deals({ entry }: { entry: ProductDeals }) {
  const count = entry.deals.length;
  return (
    <tr>
      <th scope="row">{entry.productName}</th>
      <td className={styles.num}>{formatEuro(entry.listPriceCents)}</td>
      <td>
        {entry.deals.map((deal) => (
          <span key={deal.dealId} className={styles.deal}>
            {formatEuro(deal.agreedPriceCents)}
            {deal.quantity > 1 ? ` × ${deal.quantity}` : ""}
            <span className={styles.dealState}>{deal.status === "paid" ? "paid" : "awaiting payment"}</span>
          </span>
        ))}
      </td>
      <td>
        {entry.recommendation ?? (
          <span className={styles.muted}>
            {count} {plural(count, "deal", "deals")} so far: too few to recommend a price.
          </span>
        )}
      </td>
    </tr>
  );
}

export default function ReportPage() {
  const view = getReportView();
  const { latest } = view;
  const noMarketAtAll = latest !== null && latest.productsChecked > 0 && latest.withoutMarketData === latest.productsChecked;

  return (
    <main className={styles.page}>
      <header className={styles.bar}>
        <div className={styles.brand}>
          Arctic Express<span>Merchant</span>
        </div>
        <nav className={styles.nav} aria-label="Admin">
          <Link href="/admin">Pricing rules</Link>
          <Link href="/admin/report" aria-current="page">
            Daily report
          </Link>
        </nav>
      </header>

      <section className={styles.intro}>
        <div>
          <h1 className={styles.title}>Daily report</h1>
          <p className={styles.lede}>{view.rule}</p>
        </div>
        <RunNowButton />
      </section>

      <section aria-labelledby="latest">
        <h2 id="latest" className={styles.heading}>
          Latest run
          {latest && (
            <span className={styles.when}>
              {formatWhen(latest.startedAt)}
              {latest.status !== "completed" && ` · ${latest.status}`}
            </span>
          )}
        </h2>

        {latest === null ? (
          <p className={styles.empty}>
            No run yet. Press <strong>Run now</strong> to check competitor prices and adjust your list prices.
          </p>
        ) : (
          <>
            <dl className={styles.figures}>
              <div>
                <dd>{latest.productsChecked}</dd>
                <dt>{plural(latest.productsChecked, "product checked", "products checked")}</dt>
              </div>
              <div>
                <dd>{latest.pricesChanged}</dd>
                <dt>{plural(latest.pricesChanged, "price changed", "prices changed")}</dt>
              </div>
              <div>
                <dd>{latest.floorHeld}</dd>
                <dt>{plural(latest.floorHeld, "decrease stopped by the floor", "decreases stopped by the floor")}</dt>
              </div>
            </dl>

            {noMarketAtAll && (
              <p className={styles.notice}>
                No market data yet: the run found no competitor price for any product, so every price was left as
                it is. Nothing is estimated or invented.
              </p>
            )}
            {latest.status === "failed" && (
              <p className={styles.notice}>This run stopped before the end. The lines below are what it recorded.</p>
            )}

            {latest.decisions.map((decision) => (
              <Decision key={decision.productId} decision={decision} />
            ))}
          </>
        )}
      </section>

      <section aria-labelledby="deals" className={styles.section}>
        <h2 id="deals" className={styles.heading}>
          What buyers accepted
        </h2>
        {view.deals.length === 0 ? (
          <p className={styles.empty}>
            No deals yet. Prices agreed in negotiations will appear here, next to the list price.
          </p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col" className={styles.num}>
                    List price
                  </th>
                  <th scope="col">Agreed per unit</th>
                  <th scope="col">Recommendation</th>
                </tr>
              </thead>
              <tbody>
                {view.deals.map((entry) => (
                  <Deals key={entry.productId} entry={entry} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {view.history.length > 1 && (
        <section aria-labelledby="history" className={styles.section}>
          <h2 id="history" className={styles.heading}>
            Earlier runs
          </h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Started</th>
                  <th scope="col">Status</th>
                  <th scope="col" className={styles.num}>
                    Products checked
                  </th>
                  <th scope="col" className={styles.num}>
                    Prices changed
                  </th>
                  <th scope="col" className={styles.num}>
                    Floor held
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.history.slice(1).map((run) => (
                  <tr key={run.runId}>
                    <th scope="row">{formatWhen(run.startedAt)}</th>
                    <td>{run.status}</td>
                    <td className={styles.num}>{run.productsChecked}</td>
                    <td className={styles.num}>{run.pricesChanged}</td>
                    <td className={styles.num}>{run.floorHeld}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className={styles.footnote}>
        Amounts in euros, per unit. Every competitor price links to the page it was read on. The floor is shown to
        you only; it is never shown to buyers or to the agent.
      </p>
    </main>
  );
}
