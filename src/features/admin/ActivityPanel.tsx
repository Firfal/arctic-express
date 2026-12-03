"use client";

/**
 * OWNER: issue #37. Negotiations in progress and sales, on the merchant's page.
 * Rendered by the server with real data, then refreshed from
 * GET /api/admin/activity every 1.5 s: a new negotiation or sale appears
 * without a reload, and "Pending payment" turns into "Paid".
 */
import { useEffect, useRef, useState } from "react";
import {
  CHANNEL_LABEL,
  formatAgo,
  formatDiscount,
  type AdminActivity,
  type OpenNegotiation,
  type Sale,
} from "./activity-types";
import { formatEuro } from "./money";
import styles from "./ActivityPanel.module.css";

const POLL_MS = 1500;
/** How long a row that just appeared or changed stays highlighted. */
const FRESH_MS = 6000;

const timeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Helsinki",
  hour: "2-digit",
  minute: "2-digit",
});

/** Row keys with their state: a key that is new, or whose state changed, is highlighted. */
function keysOf(activity: AdminActivity): Map<string, string> {
  const keys = new Map<string, string>();
  for (const row of activity.open) keys.set(row.id, "open");
  for (const row of activity.sales) keys.set(row.dealId, row.status);
  return keys;
}

function Buyer({ kind, label }: { kind: OpenNegotiation["buyerKind"]; label: string | null }) {
  return (
    <>
      <span className={kind === "agent" ? styles.agent : styles.human}>{kind === "agent" ? "AI agent" : "Human"}</span>
      {label ? <span className={styles.buyerLabel}>{label}</span> : null}
    </>
  );
}

function OpenRow({ row, now, fresh, showLast }: { row: OpenNegotiation; now: string; fresh: boolean; showLast: boolean }) {
  return (
    <tr className={fresh ? styles.fresh : undefined}>
      <th scope="row" className={styles.product}>
        {row.productName}
      </th>
      <td className={styles.left}>{CHANNEL_LABEL[row.channel]}</td>
      <td className={styles.left}>
        <Buyer kind={row.buyerKind} label={row.buyerLabel} />
      </td>
      <td>{formatEuro(row.listPriceCents)}</td>
      {showLast ? <td>{row.lastPriceCents === null ? "" : formatEuro(row.lastPriceCents)}</td> : null}
      <td>{row.messageCount}</td>
      <td className={styles.muted}>{formatAgo(row.lastActivityAt, now)}</td>
    </tr>
  );
}

function SaleRow({ row, fresh }: { row: Sale; fresh: boolean }) {
  return (
    <tr className={fresh ? styles.fresh : undefined}>
      <td className={`${styles.left} ${styles.muted}`}>{timeFmt.format(new Date(row.agreedAt))}</td>
      <th scope="row" className={styles.product}>
        {row.productName}
        {row.quantity > 1 ? <span className={styles.quantity}> × {row.quantity}</span> : null}
      </th>
      <td className={styles.left}>
        <Buyer kind={row.buyerKind} label={row.buyerLabel} />
        <span className={styles.channel}>{CHANNEL_LABEL[row.channel]}</span>
      </td>
      <td className={styles.muted}>{formatEuro(row.listPriceCents)}</td>
      <td className={styles.agreed}>{formatEuro(row.agreedPriceCents)}</td>
      <td>{formatDiscount(row.discountTenths)}</td>
      <td>
        {row.marginOverFloorCents === null ? (
          <span className={styles.muted}>No rules</span>
        ) : (
          `${row.marginOverFloorCents < 0 ? "−" : "+"}${formatEuro(Math.abs(row.marginOverFloorCents))}`
        )}
      </td>
      <td className={styles.left}>
        <span className={row.status === "paid" ? styles.paid : styles.pending}>
          {row.status === "paid" ? "Paid" : "Pending payment"}
        </span>
      </td>
    </tr>
  );
}

export function Activity({ initial }: { initial: AdminActivity }) {
  const [activity, setActivity] = useState(initial);
  const [live, setLive] = useState(true);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const known = useRef(keysOf(initial));

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clearers: ReturnType<typeof setTimeout>[] = [];

    async function poll() {
      try {
        const response = await fetch("/api/admin/activity", { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as AdminActivity;
        if (stopped) return;
        const keys = keysOf(next);
        const changed = [...keys].filter(([key, state]) => known.current.get(key) !== state).map(([key]) => key);
        known.current = keys;
        setActivity(next);
        setLive(true);
        if (changed.length > 0) {
          setFresh((current) => new Set([...current, ...changed]));
          clearers.push(
            setTimeout(() => {
              setFresh((current) => new Set([...current].filter((key) => !changed.includes(key))));
            }, FRESH_MS),
          );
        }
      } catch {
        // Keep what is on screen: a missed poll must not blank the page on stage.
        if (!stopped) setLive(false);
      } finally {
        if (!stopped) timer = setTimeout(poll, POLL_MS);
      }
    }

    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearers.forEach(clearTimeout);
    };
  }, []);

  const { summary, open, sales, now } = activity;
  // The database holds no offer yet: the column shows only once a row has one.
  const showLast = open.some((row) => row.lastPriceCents !== null);

  return (
    <div className={styles.activity}>
      <p className={styles.status} role="status">
        <span className={live ? styles.dot : styles.dotOff} aria-hidden="true" />
        {live ? "Live" : "Connection lost, retrying"}
      </p>

      <dl className={styles.summary}>
        <div>
          <dt>In negotiation now</dt>
          <dd className={summary.inProgress > 0 ? styles.hot : undefined}>{summary.inProgress}</dd>
        </div>
        <div>
          <dt>Sales today</dt>
          <dd>{summary.salesToday}</dd>
        </div>
        <div>
          <dt>Revenue today</dt>
          <dd>{formatEuro(summary.paidTodayCents)}</dd>
          <dd className={styles.sub}>
            {summary.pendingTodayCents > 0 ? `${formatEuro(summary.pendingTodayCents)} pending payment` : "paid today"}
          </dd>
        </div>
        <div>
          <dt>Average price vs list</dt>
          <dd>{summary.averageVsListPercent === null ? "–" : `${summary.averageVsListPercent}%`}</dd>
          <dd className={styles.sub}>{summary.averageVsListPercent === null ? "no sale today" : "of list price, today"}</dd>
        </div>
      </dl>

      <section aria-labelledby="in-progress">
        <h2 id="in-progress" className={styles.heading}>
          In progress
        </h2>
        {open.length === 0 ? (
          <p className={styles.empty}>
            No negotiation yet. One appears here as soon as a buyer, or a buyer&apos;s agent, opens the chat.
          </p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col" className={styles.left}>Product</th>
                  <th scope="col" className={styles.left}>Channel</th>
                  <th scope="col" className={styles.left}>Buyer</th>
                  <th scope="col">List price</th>
                  {showLast ? <th scope="col">Last price</th> : null}
                  <th scope="col">Messages</th>
                  <th scope="col">Last activity</th>
                </tr>
              </thead>
              <tbody>
                {open.map((row) => (
                  <OpenRow key={row.id} row={row} now={now} fresh={fresh.has(row.id)} showLast={showLast} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {summary.inProgress > open.length ? (
          <p className={styles.more}>and {summary.inProgress - open.length} more</p>
        ) : null}
      </section>

      <section aria-labelledby="sales">
        <h2 id="sales" className={styles.heading}>
          Sales
        </h2>
        {sales.length === 0 ? (
          <p className={styles.empty}>No sale yet. A deal appears here the moment both sides agree on a price.</p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col" className={styles.left}>Time</th>
                  <th scope="col" className={styles.left}>Product</th>
                  <th scope="col" className={styles.left}>Buyer</th>
                  <th scope="col">List price</th>
                  <th scope="col">Agreed price</th>
                  <th scope="col">Discount</th>
                  <th scope="col">Over floor</th>
                  <th scope="col" className={styles.left}>Payment</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((row) => (
                  <SaleRow key={row.dealId} row={row} fresh={fresh.has(row.dealId)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
