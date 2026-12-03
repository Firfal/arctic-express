"use client";
/**
 * OWNER: issue #4 follow-up. Merchant overview (design v3, Linear-style dark).
 *
 * Renders the `OverviewData` built on the server by ./load.ts. Works in the
 * browser: search filters the tables (⌘K), the range switch changes the
 * negotiation revenue tile, Export downloads today's decisions as CSV, and
 * Run now calls POST /api/pricing/run then reloads the data. Two small modals:
 * a price change (why + Keenable sources) and a negotiation (who, why, moments).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiError, RunPricingResponse } from "@/lib/contract";
import { PriceChart, RevenueBars } from "./Charts";
import {
  STATE_COLOR,
  STATE_LABEL,
  TONE_COLOR,
  TONE_LABEL,
  type Negotiation,
  type OverviewData,
  type PriceChange,
  type Tone,
} from "./data";
import s from "./Overview.module.css";
import { StoreModal } from "./StoreModal";

type Open = { kind: "price"; item: PriceChange } | { kind: "nego"; item: Negotiation } | { kind: "store" } | null;
type Range = "today" | "7d" | "30d";
type RunState = { kind: "idle" } | { kind: "running" } | { kind: "done" | "error"; message: string };

const RANGES: { id: Range; label: string; days: number; word: string; prev: string }[] = [
  { id: "today", label: "Today", days: 1, word: "today", prev: "yesterday" },
  { id: "7d", label: "7 days", days: 7, word: "7 days", prev: "last week" },
  { id: "30d", label: "30 days", days: 30, word: "30 days", prev: "last month" },
];

function euro(cents: number): string {
  return `€${Math.round(cents / 100).toLocaleString("en-US")}`;
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

const SearchIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
    <circle cx="7" cy="7" r="5" />
    <path d="M11 11l3.5 3.5" strokeLinecap="round" />
  </svg>
);

const BellIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
    <path d="M4 11V7a4 4 0 118 0v4l1.2 1.5H2.8L4 11z" strokeLinejoin="round" />
    <path d="M6.5 14a1.5 1.5 0 003 0" strokeLinecap="round" />
  </svg>
);

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function runMessage(body: RunPricingResponse): string {
  const changed = body.report.changes.length;
  if (body.report.competitorPrices.length === 0) return "Run complete · no market data came back, so no price moved.";
  if (changed === 0) return "Run complete · every price already matches the market.";
  return `Run complete · ${plural(changed, "price", "prices")} changed.`;
}

function downloadCsv(changes: PriceChange[], dateLabel: string) {
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const header = ["Product", "Status", "Old price", "New price", "Market median", "Floor", "Margin per sale", "Why", "Sources"];
  const lines = changes.map((c) =>
    [
      c.product,
      TONE_LABEL[c.tone].replace(/^\S+\s/, ""),
      c.from,
      c.to,
      c.marketMedian,
      c.floor,
      c.marginPerSale,
      c.why,
      c.sources.map((src) => `${src.site} ${src.price}`).join("; "),
    ]
      .map(cell)
      .join(","),
  );
  const blob = new Blob([[header.map(cell).join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pricing-${dateLabel.toLowerCase().replace(/\s+/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function Overview({ fontClassName, data }: { fontClassName: string; data: OverviewData }) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<Range>("7d");
  const [run, setRun] = useState<RunState>({ kind: "idle" });
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (run.kind !== "done" && run.kind !== "error") return;
    const t = setTimeout(() => setRun({ kind: "idle" }), 6000);
    return () => clearTimeout(t);
  }, [run]);

  async function runNow() {
    setRun({ kind: "running" });
    try {
      const response = await fetch("/api/pricing/run", { method: "POST" });
      const body = (await response.json()) as RunPricingResponse | ApiError;
      if (!response.ok || "error" in body) {
        setRun({ kind: "error", message: "error" in body ? body.error.message : "The pricing run failed." });
        return;
      }
      setRun({ kind: "done", message: runMessage(body) });
      router.refresh();
    } catch {
      setRun({ kind: "error", message: "The server could not be reached. No price changed." });
    }
  }

  const openPrice = (item: PriceChange) => setOpen({ kind: "price", item });

  const byTone = (tone: Tone) => data.changes.filter((c) => c.tone === tone);

  const money = useMemo(() => {
    const r = RANGES.find((x) => x.id === range)!;
    const now = data.deals.filter((d) => d.ageDays < r.days);
    const before = data.deals.filter((d) => d.ageDays >= r.days && d.ageDays < r.days * 2);
    const total = now.reduce((sum, d) => sum + d.cents, 0);
    const prev = before.reduce((sum, d) => sum + d.cents, 0);
    const trend = prev > 0 ? Math.round(((total - prev) * 100) / prev) : null;
    return { r, total, count: now.length, trend };
  }, [data.deals, range]);

  const q = query.trim().toLowerCase();
  const match = (...fields: (string | undefined)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q));
  const negotiations = data.negotiations.filter((n) => match(n.buyer, n.buyerDetail, n.product, n.subtitle, STATE_LABEL[n.state]));
  const products = data.changes.filter((p) => match(p.product, TONE_LABEL[p.tone]));

  const toneTile = (tone: "lowered" | "raised" | "held", label: [string, string], cls: string | undefined, color: string, lightColor: string, symbol: string) => {
    const items = byTone(tone);
    const first = items[0];
    const sub = !first
      ? "None in the last run"
      : tone === "held"
        ? `${first.product} · market below floor`
        : `${first.product} ${first.delta}${items.length > 1 ? ` · +${items.length - 1} more` : ""}`;
    const clickable = Boolean(first);
    return (
      <div
        role={clickable ? "button" : undefined}
        tabIndex={clickable ? 0 : undefined}
        className={`${s.kpi} ${cls} ${clickable ? s.clickable : ""}`}
        onClick={() => first && openPrice(first)}
        onKeyDown={(e) => first && e.key === "Enter" && openPrice(first)}
      >
        <div className={s.kpiN} style={{ color }}>
          {symbol} {items.length}
        </div>
        <div className={s.kpiL} style={{ color: lightColor }}>
          {items.length === 1 ? label[0] : label[1]}
        </div>
        <div className={s.kpiS}>{sub}</div>
      </div>
    );
  };

  const running = run.kind === "running";

  return (
    <div className={`${s.root} ${fontClassName}`}>
      <header className={s.topbar}>
        <div className={s.topLeft}>
          <span className={s.mark} />
          <span className={s.product}>Sauna Shipper</span>
          <span className={s.slash}>/</span>
          <button type="button" className={s.switcher} onClick={() => setOpen({ kind: "store" })} aria-label="Store settings">
            <span className={s.storeAv}>{initials(data.storeName)}</span>
            <span className={s.t1}>{data.storeName}</span>
            <span className={s.t3}>
              <span className={s.dot} style={{ background: "#4CB782", marginLeft: 4 }} />
              Live
            </span>
            <span className={s.t4}>▾</span>
          </button>
        </div>
        <div className={s.topRight}>
          <label className={s.search}>
            <SearchIcon />
            <input
              ref={searchRef}
              className={s.searchInput}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && (setQuery(""), e.currentTarget.blur())}
              placeholder="Search products, negotiations…"
              aria-label="Search products and negotiations"
            />
            <span className={s.kbd}>⌘K</span>
          </label>
          <span className={s.iconBtn} aria-label="Notifications">
            <BellIcon />
            {data.negotiations.some((n) => n.state === "paid") && <span className={s.badgeDot} />}
          </span>
          <button type="button" className={s.avatar} onClick={() => setOpen({ kind: "store" })} aria-label="Store settings">
            {initials(data.storeName)}
          </button>
        </div>
      </header>

      <div className={s.app}>
        <div className={s.pageHead}>
          <div>
            <h1 className={s.h1}>Overview</h1>
            <div className={`${s.t4} ${s.pageSub}`}>
              {data.dateLabel} · {data.lastRunLabel ? `Last run ${data.lastRunLabel}` : "No run yet"} · Started with Run now
            </div>
          </div>
          <div className={s.actions}>
            <span className={s.seg} role="tablist" aria-label="Revenue period">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={range === r.id}
                  className={`${s.segItem} ${range === r.id ? s.segOn : ""}`}
                  onClick={() => setRange(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </span>
            <button type="button" className={s.ghostBtn} onClick={() => downloadCsv(data.changes, data.dateLabel)}>
              Export
            </button>
            <button type="button" className={s.runNow} onClick={runNow} disabled={running} aria-busy={running}>
              {running ? (
                <>
                  <span className={s.spinner} aria-hidden /> Running…
                </>
              ) : (
                "Run now"
              )}
            </button>
          </div>
        </div>

        <p className={s.sec}>Last run</p>
        <div className={s.kpis}>
          <div className={s.kpi}>
            <div className={s.kpiN} style={{ color: "#F7F8F8" }}>{data.competitorsChecked}</div>
            <div className={`${s.kpiL} ${s.t3}`}>{data.competitorsChecked === 1 ? "competitor checked" : "competitors checked"}</div>
            <div className={s.kpiS}>via Keenable · {plural(data.productsChecked, "product", "products")}</div>
          </div>
          {toneTile("lowered", ["price lowered", "prices lowered"], s.kpiLowered, "#828FFF", "#C7CBFF", "↓")}
          {toneTile("raised", ["price raised", "prices raised"], s.kpiRaised, "#4CB782", "#A6E3C4", "↑")}
          {toneTile("held", ["held at floor", "held at floor"], s.kpiHeld, "#F2C94C", "#F5DE96", "=")}
          <div className={`${s.kpi} ${s.kpiMoney}`}>
            <div className={s.kpiN} style={{ color: "#4CB782", fontSize: 38 }}>+{euro(money.total)}</div>
            <div className={s.kpiL} style={{ color: "#A6E3C4" }}>from negotiations · {money.r.word}</div>
            <div className={s.kpiS}>
              {plural(money.count, "deal", "deals")}
              {money.trend !== null && ` · ${money.trend >= 0 ? "+" : ""}${money.trend}% vs ${money.r.prev}`}
            </div>
          </div>
        </div>

        <div className={s.g2}>
          <div className={s.wd}>
            <div className={s.ttl}>
              <span>Price vs market</span>
              {data.priceSeries && (
                <span className={s.legend}>
                  <span className={s.t3}>
                    <span className={s.legendLine} style={{ background: "#F7F8F8" }} />
                    {data.priceSeries.product}
                  </span>
                  <span className={s.t3}>
                    <span className={s.legendLine} style={{ background: "#62666D" }} />
                    Market
                  </span>
                </span>
              )}
            </div>
            {data.priceSeries ? (
              <PriceChart series={data.priceSeries} />
            ) : (
              <div className={s.empty}>No market data yet. Press Run now to check competitor prices.</div>
            )}
          </div>
          <div className={s.wd}>
            <div className={s.ttl}>
              <span>Negotiation revenue</span>
              <span className={`${s.t4} ${s.small}`}>7 days</span>
            </div>
            <RevenueBars bars={data.revenueBars} />
          </div>
        </div>

        <div className={s.g2}>
          <div className={s.wd}>
            <p className={s.ttl}>
              <span>Recent negotiations</span>
              <Link href="/admin/report" className={s.viewAll}>View all →</Link>
            </p>
            <div className={s.well}>
              <div className={`${s.row} ${s.negRow} ${s.hd}`}>
                <span>Buyer</span>
                <span>Product</span>
                <span>Price</span>
                <span>Status</span>
              </div>
              {negotiations.map((n) => (
                <div
                  key={n.id}
                  className={`${s.row} ${s.negRow} ${s.clickable}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpen({ kind: "nego", item: n })}
                  onKeyDown={(e) => e.key === "Enter" && setOpen({ kind: "nego", item: n })}
                >
                  <span className={s.t1}>
                    {n.buyer}
                    {n.buyerDetail && <span className={`${s.t4} ${s.light}`}> · {n.buyerDetail}</span>}
                  </span>
                  <span>{n.product}</span>
                  {n.closedPrice ? (
                    <span>
                      <span className={s.t4}>{n.listPrice}</span> → <span className={s.t1}>{n.closedPrice}</span>
                    </span>
                  ) : (
                    <span className={s.t4}>{n.state === "open" ? "In progress" : "No deal"}</span>
                  )}
                  <span>
                    <span className={s.dot} style={{ background: STATE_COLOR[n.state] }} />
                    {STATE_LABEL[n.state]}
                  </span>
                </div>
              ))}
              {negotiations.length === 0 && <div className={`${s.row} ${s.t4}`}>No negotiation matches “{query}”.</div>}
            </div>
          </div>
          <div className={s.wd}>
            <p className={s.ttl}>Buyer trends</p>
            <div className={s.well}>
              {data.buyerTrends.map(([k, v]) => (
                <div key={k} className={`${s.row} ${s.kvRow}`}>
                  <span>{k}</span>
                  <span className={s.t1}>{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className={`${s.g2} ${s.g2Last}`}>
          <div className={s.wd}>
            <p className={s.ttl}>
              <span>Products</span>
              <Link href="/admin" className={s.viewAll}>Pricing rules →</Link>
            </p>
            <div className={s.well}>
              <div className={`${s.row} ${s.prdRow} ${s.hd}`}>
                <span>Product</span>
                <span>Price today</span>
                <span>Margin</span>
                <span>Status</span>
              </div>
              {products.map((p) => (
                <div
                  key={p.id}
                  className={`${s.row} ${s.prdRow} ${s.clickable}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => openPrice(p)}
                  onKeyDown={(e) => e.key === "Enter" && openPrice(p)}
                >
                  <span className={s.t1}>{p.product}</span>
                  <span>
                    {p.from !== p.to && (
                      <>
                        <span className={s.t4}>{p.from}</span> →{" "}
                      </>
                    )}
                    <span className={s.t1}>{p.to}</span>
                  </span>
                  <span className={s.t3}>{p.marginPerSale} / sale</span>
                  <span style={{ color: TONE_COLOR[p.tone] }}>{TONE_LABEL[p.tone]}</span>
                </div>
              ))}
              {products.length === 0 && <div className={`${s.row} ${s.t4}`}>No product matches “{query}”.</div>}
            </div>
          </div>
          <div className={s.wd}>
            <p className={s.ttl}>
              <span>
                <span className={`${s.dot} ${running ? s.pulse : ""}`} style={{ background: "#4CB782" }} />
                Agent activity
              </span>
            </p>
            <div className={`${s.well} ${s.activity}`}>
              {data.activity.map(([t, verb, what], i) => (
                <div key={i}>
                  <span className={s.t4}>{t}</span> <span className={s.t3}>{verb}</span> {what}
                </div>
              ))}
              {running && (
                <div>
                  <span className={s.t4}>now</span> <span className={s.t3}>checking</span> competitor prices…
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {(run.kind === "done" || run.kind === "error") && (
        <div className={`${s.toast} ${run.kind === "error" ? s.toastError : ""}`} role={run.kind === "error" ? "alert" : "status"}>
          {run.message}
        </div>
      )}

      {open && <div className={s.overlay} onClick={() => setOpen(null)} />}
      {open?.kind === "price" && <PriceModal p={open.item} onClose={() => setOpen(null)} />}
      {open?.kind === "nego" && <NegoModal n={open.item} onClose={() => setOpen(null)} />}
      {open?.kind === "store" && (
        <StoreModal
          storeName={data.storeName}
          initials={initials(data.storeName)}
          store={data.store}
          lastRunLabel={data.lastRunLabel}
          revenue30={euro(data.deals.filter((d) => d.ageDays < 30).reduce((sum, d) => sum + d.cents, 0))}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function Close({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className={`${s.close} ${s.t4}`} onClick={onClose} aria-label="Close">
      ✕
    </button>
  );
}

function PriceModal({ p, onClose }: { p: PriceChange; onClose: () => void }) {
  return (
    <div className={s.modal} role="dialog" aria-modal="true" aria-label={p.product}>
      <div className={s.modalHead}>
        <div>
          <div className={`${s.t4} ${s.eyebrow}`}>{p.eyebrow}</div>
          <div className={s.mt}>{p.product}</div>
          <div className={s.subline}>
            <span className={s.t4}>{p.from}</span> →{" "}
            <span className={s.t1} style={{ color: TONE_COLOR[p.tone] }}>{p.to}</span>
          </div>
        </div>
        <Close onClose={onClose} />
      </div>
      <div className={s.stats}>
        <Stat k="Market median" v={p.marketMedian} />
        <Stat k="Margin / sale" v={p.marginPerSale} />
        <Stat k="Floor" v={p.floor} />
      </div>
      <div className={s.lab}>Why</div>
      <div className={s.why}>{p.why}</div>
      <div className={s.lab}>Sources · Keenable</div>
      <div className={s.well}>
        {p.sources.map((src) => (
          <div key={src.url + src.price} className={`${s.row} ${s.srcRow} ${s.mRow}`}>
            <span>{src.site}</span>
            <span className={s.t1}>{src.price}</span>
            <a className={s.link} href={src.url} target="_blank" rel="noreferrer" aria-label={`Open ${src.site}`}>
              ↗
            </a>
          </div>
        ))}
        {p.sources.length === 0 && <div className={`${s.row} ${s.mRow} ${s.t4}`}>No competitor price found.</div>}
      </div>
    </div>
  );
}

function NegoModal({ n, onClose }: { n: Negotiation; onClose: () => void }) {
  const done = n.state === "paid";
  return (
    <div className={s.modal} role="dialog" aria-modal="true" aria-label={n.title}>
      <div className={s.modalHead}>
        <div>
          <div className={`${s.t4} ${s.eyebrow}`}>{n.eyebrow}</div>
          <div className={s.mt}>{n.title}</div>
          <div className={`${s.t3} ${s.subline}`}>{n.subtitle}</div>
        </div>
        <Close onClose={onClose} />
      </div>
      <div className={s.stats}>
        <div className={s.stat}>
          <div className={s.statK}>Closed at</div>
          <div className={s.statV}>
            {n.closedPrice ? (
              <>
                <span className={`${s.t4} ${s.statFrom}`}>{n.listPrice}</span> {n.closedPrice}
              </>
            ) : (
              "No deal"
            )}
          </div>
        </div>
        <div className={s.stat}>
          <div className={s.statK}>Revenue</div>
          <div className={s.statV} style={{ color: done ? "#4CB782" : undefined }}>{n.revenue}</div>
        </div>
        <div className={s.stat}>
          <div className={s.statK}>Status</div>
          <div className={s.statV}>
            <span className={s.dot} style={{ background: STATE_COLOR[n.state] }} />
            {STATE_LABEL[n.state]}
          </div>
        </div>
      </div>
      <div className={s.lab}>Why</div>
      <div className={s.why}>{n.why}</div>
      <div className={s.lab}>Key moments</div>
      <div className={s.well}>
        {n.moments.map((m, i) => (
          <div key={i} className={`${s.row} ${s.kvRow} ${s.mRow}`}>
            <span>
              {m.text}
              {m.link && <span style={{ color: "#7170FF" }}> ↗</span>}
            </span>
            <span className={`${s.badge} ${s[m.verdict]}`}>{m.label}</span>
          </div>
        ))}
        {n.moments.length === 0 && <div className={`${s.row} ${s.mRow} ${s.t4}`}>No message yet.</div>}
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className={s.stat}>
      <div className={s.statK}>{k}</div>
      <div className={s.statV}>{v}</div>
    </div>
  );
}
