"use client";
/**
 * OWNER: issue #4 follow-up. Merchant overview (design v3, Linear-style dark).
 *
 * One page of widgets. Two small modals: a price change (why + Keenable
 * sources) and a negotiation (who, why, key moments). Static demo data
 * from ./data, logged in FAKES.md.
 */
import { useEffect, useState } from "react";
import { PriceChart, RevenueBars } from "./Charts";
import {
  ACTIVITY,
  BUYER_TRENDS,
  NEGOTIATIONS,
  PRICE_CHANGES,
  TONE_COLOR,
  TONE_LABEL,
  type Negotiation,
  type PriceChange,
} from "./data";
import s from "./Overview.module.css";

type Open = { kind: "price"; item: PriceChange } | { kind: "nego"; item: Negotiation } | null;

const byTone = (tone: PriceChange["tone"]) => PRICE_CHANGES.find((p) => p.tone === tone)!;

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

export function Overview({ fontClassName }: { fontClassName: string }) {
  const [open, setOpen] = useState<Open>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const openPrice = (item: PriceChange) => setOpen({ kind: "price", item });

  return (
    <div className={`${s.root} ${fontClassName}`}>
      <header className={s.topbar}>
        <div className={s.topLeft}>
          <span className={s.mark} />
          <span className={s.product}>Arctic Express</span>
          <span className={s.slash}>/</span>
          <span className={s.switcher}>
            <span className={s.storeAv}>AO</span>
            <span className={s.t1}>Aurora Outfitters</span>
            <span className={s.t3}>
              <span className={s.dot} style={{ background: "#4CB782", marginLeft: 4 }} />
              Live
            </span>
            <span className={s.t4}>▾</span>
          </span>
        </div>
        <div className={s.topRight}>
          <span className={s.search}>
            <SearchIcon />
            Search products, negotiations…
            <span className={s.kbd}>⌘K</span>
          </span>
          <span className={s.iconBtn} aria-label="Notifications">
            <BellIcon />
            <span className={s.badgeDot} />
          </span>
          <span className={s.avatar}>AO</span>
        </div>
      </header>

      <div className={s.app}>
        <div className={s.pageHead}>
          <div>
            <h1 className={s.h1}>Overview</h1>
            <div className={`${s.t4} ${s.pageSub}`}>Thursday 3 December · Last run 07:00 · Next run tomorrow 07:00</div>
          </div>
          <div className={s.actions}>
            <span className={s.seg}>
              <span className={`${s.segItem} ${s.segOn}`}>Today</span>
              <span className={s.segItem}>7 days</span>
              <span className={s.segItem}>30 days</span>
            </span>
            <button type="button" className={s.ghostBtn}>Export</button>
            <button type="button" className={s.runNow}>Run now</button>
          </div>
        </div>

        <p className={s.sec}>This morning</p>
        <div className={s.kpis}>
          <div className={s.kpi}>
            <div className={s.kpiN} style={{ color: "#F7F8F8" }}>9</div>
            <div className={`${s.kpiL} ${s.t3}`}>competitors checked</div>
            <div className={s.kpiS}>via Keenable · 3 products</div>
          </div>
          <div role="button" tabIndex={0} className={`${s.kpi} ${s.kpiLowered} ${s.clickable}`} onClick={() => openPrice(byTone("lowered"))} onKeyDown={(e) => e.key === "Enter" && openPrice(byTone("lowered"))}>
            <div className={s.kpiN} style={{ color: "#828FFF" }}>↓ 1</div>
            <div className={s.kpiL} style={{ color: "#C7CBFF" }}>price lowered</div>
            <div className={s.kpiS}>Merino −€4</div>
          </div>
          <div role="button" tabIndex={0} className={`${s.kpi} ${s.kpiRaised} ${s.clickable}`} onClick={() => openPrice(byTone("raised"))} onKeyDown={(e) => e.key === "Enter" && openPrice(byTone("raised"))}>
            <div className={s.kpiN} style={{ color: "#4CB782" }}>↑ 1</div>
            <div className={s.kpiL} style={{ color: "#A6E3C4" }}>price raised</div>
            <div className={s.kpiS}>Parka +€20</div>
          </div>
          <div role="button" tabIndex={0} className={`${s.kpi} ${s.kpiHeld} ${s.clickable}`} onClick={() => openPrice(byTone("held"))} onKeyDown={(e) => e.key === "Enter" && openPrice(byTone("held"))}>
            <div className={s.kpiN} style={{ color: "#F2C94C" }}>= 1</div>
            <div className={s.kpiL} style={{ color: "#F5DE96" }}>held at floor</div>
            <div className={s.kpiS}>Boots · market below floor</div>
          </div>
          <div className={`${s.kpi} ${s.kpiMoney}`}>
            <div className={s.kpiN} style={{ color: "#4CB782", fontSize: 38 }}>+€612</div>
            <div className={s.kpiL} style={{ color: "#A6E3C4" }}>from negotiations · 7 days</div>
            <div className={s.kpiS}>4 deals · +18% vs last week</div>
          </div>
        </div>

        <div className={s.g2}>
          <div className={s.wd}>
            <div className={s.ttl}>
              <span>Price vs market</span>
              <span className={s.legend}>
                <span className={s.t3}>
                  <span className={s.legendLine} style={{ background: "#F7F8F8" }} />
                  Merino
                </span>
                <span className={s.t3}>
                  <span className={s.legendLine} style={{ background: "#62666D" }} />
                  Market
                </span>
              </span>
            </div>
            <PriceChart />
          </div>
          <div className={s.wd}>
            <div className={s.ttl}>
              <span>Negotiation revenue</span>
              <span className={`${s.t4} ${s.small}`}>7 days</span>
            </div>
            <RevenueBars />
          </div>
        </div>

        <div className={s.g2}>
          <div className={s.wd}>
            <p className={s.ttl}>
              <span>Recent negotiations</span>
              <span className={s.viewAll}>View all →</span>
            </p>
            <div className={s.well}>
              <div className={`${s.row} ${s.negRow} ${s.hd}`}>
                <span>Buyer</span>
                <span>Product</span>
                <span>Price</span>
                <span>Status</span>
              </div>
              {NEGOTIATIONS.map((n) => (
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
                    <span className={s.t4}>No deal</span>
                  )}
                  <span>
                    <span className={s.dot} style={{ background: n.paid ? "#4CB782" : "#62666D" }} />
                    {n.paid ? "Paid" : "Closed"}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className={s.wd}>
            <p className={s.ttl}>Buyer trends</p>
            <div className={s.well}>
              {BUYER_TRENDS.map(([k, v]) => (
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
              <span className={s.viewAll}>Pricing rules →</span>
            </p>
            <div className={s.well}>
              <div className={`${s.row} ${s.prdRow} ${s.hd}`}>
                <span>Product</span>
                <span>Price today</span>
                <span>Margin</span>
                <span>Status</span>
              </div>
              {PRICE_CHANGES.map((p) => (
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
                    <span className={s.t4}>{p.from}</span> → <span className={s.t1}>{p.to}</span>
                  </span>
                  <span className={s.t3}>{p.marginPerSale} / sale</span>
                  <span style={{ color: TONE_COLOR[p.tone] }}>{TONE_LABEL[p.tone]}</span>
                </div>
              ))}
            </div>
          </div>
          <div className={s.wd}>
            <p className={s.ttl}>
              <span>
                <span className={s.dot} style={{ background: "#4CB782" }} />
                Agent activity
              </span>
            </p>
            <div className={`${s.well} ${s.activity}`}>
              {ACTIVITY.map(([t, verb, what], i) => (
                <div key={i}>
                  <span className={s.t4}>{t}</span> <span className={s.t3}>{verb}</span> {what}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {open && <div className={s.overlay} onClick={() => setOpen(null)} />}
      {open?.kind === "price" && <PriceModal p={open.item} onClose={() => setOpen(null)} />}
      {open?.kind === "nego" && <NegoModal n={open.item} onClose={() => setOpen(null)} />}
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
          <div key={src.site} className={`${s.row} ${s.srcRow} ${s.mRow}`}>
            <span>{src.site}</span>
            <span className={s.t1}>{src.price}</span>
            <a className={s.link} href={src.url} target="_blank" rel="noreferrer" aria-label={`Open ${src.site}`}>
              ↗
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}

function NegoModal({ n, onClose }: { n: Negotiation; onClose: () => void }) {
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
          <div className={s.statV} style={{ color: n.paid ? "#4CB782" : undefined }}>{n.revenue}</div>
        </div>
        <div className={s.stat}>
          <div className={s.statK}>Status</div>
          <div className={s.statV}>
            <span className={s.dot} style={{ background: n.paid ? "#4CB782" : "#62666D" }} />
            {n.paid ? "Paid" : "Closed"}
          </div>
        </div>
      </div>
      <div className={s.lab}>Why</div>
      <div className={s.why}>{n.why}</div>
      <div className={s.lab}>Key moments</div>
      <div className={s.well}>
        {n.moments.map((m) => (
          <div key={m.text} className={`${s.row} ${s.kvRow} ${s.mRow}`}>
            <span>
              {m.text}
              {m.link && <span style={{ color: "#7170FF" }}> ↗</span>}
            </span>
            <span className={`${s.badge} ${s[m.verdict]}`}>{m.label}</span>
          </div>
        ))}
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
