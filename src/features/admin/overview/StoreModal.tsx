"use client";
/**
 * OWNER: issue #4 follow-up. The store window: opens from the store switcher
 * or the avatar. A short profile of the store and how its agents are set up,
 * in four tabs. Read-only; edits go to /admin (pricing rules).
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { StoreInfo } from "./data";
import m from "./StoreModal.module.css";

type Tab = "profile" | "pricing" | "negotiation" | "connections";

const I = {
  store: <path d="M2.5 6.5h11M3 6.5l1-3.5h8l1 3.5M3.5 6.5V13h9V6.5M6.5 13v-3.5h3V13" />,
  tag: <path d="M8.5 2.5h5v5l-6 6-5-5 6-6zM11 5h.01" />,
  chat: <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2v-7z" />,
  plug: <path d="M6 2.5v3M10 2.5v3M4.5 5.5h7v2.5a3.5 3.5 0 01-7 0V5.5zM8 11.5v2" />,
};

const Icon = ({ d }: { d: ReactNode }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

const NAV: { group: string; items: { id: Tab; label: string; icon: ReactNode }[] }[] = [
  { group: "Store", items: [{ id: "profile", label: "Profile", icon: I.store }] },
  {
    group: "Agents",
    items: [
      { id: "pricing", label: "Pricing agent", icon: I.tag },
      { id: "negotiation", label: "Negotiation", icon: I.chat },
    ],
  },
  { group: "Setup", items: [{ id: "connections", label: "Connections", icon: I.plug }] },
];

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function Row({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className={m.row}>
      <div className={m.rowText}>
        <div className={m.rowTitle}>{title}</div>
        {sub && <div className={m.rowSub}>{sub}</div>}
      </div>
      {children && <div className={m.rowSide}>{children}</div>}
    </div>
  );
}

function Pill({ tone, children }: { tone: "on" | "wait" | "off" | "test"; children: ReactNode }) {
  return (
    <span className={`${m.pill} ${m[tone]}`}>
      <span className={m.pillDot} />
      {children}
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={m.btn}
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

export function StoreModal({
  storeName,
  initials,
  store,
  lastRunLabel,
  revenue30,
  onClose,
}: {
  storeName: string;
  initials: string;
  store: StoreInfo;
  lastRunLabel: string | null;
  revenue30: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("profile");
  // The window only opens after a click, so it always renders in the browser.
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  const widget = `<script src="${origin}/widget/widget.js" async></script>`;
  const mcp = `${origin}/api/mcp`;

  return (
    <div className={m.modal} role="dialog" aria-modal="true" aria-label={`${storeName} settings`}>
      <nav className={m.nav}>
        <div className={m.navTitle}>Settings</div>
        {NAV.map((g) => (
          <div key={g.group}>
            <div className={m.navGroup}>{g.group}</div>
            {g.items.map((it) => (
              <button
                key={it.id}
                type="button"
                className={`${m.navItem} ${tab === it.id ? m.navOn : ""}`}
                onClick={() => setTab(it.id)}
              >
                <Icon d={it.icon} />
                {it.label}
              </button>
            ))}
          </div>
        ))}
        <div className={m.navFoot}>Sauna Shipper · 1% of negotiated sales</div>
      </nav>

      <div className={m.body}>
        <button type="button" className={m.close} onClick={onClose} aria-label="Close">
          ✕
        </button>

        {tab === "profile" && (
          <>
            <h2 className={m.h2}>Profile</h2>
            <div className={m.sec}>Your store</div>
            <div className={m.card}>
              <div className={m.row}>
                <div className={m.ident}>
                  <span className={m.av}>{initials}</span>
                  <div>
                    <div className={m.rowTitle}>{storeName}</div>
                    <div className={m.rowSub}>{host(store.url) || "No address yet"}</div>
                  </div>
                </div>
                {store.url && (
                  <a className={m.btn} href={store.url} target="_blank" rel="noreferrer">
                    Open store ↗
                  </a>
                )}
              </div>
              <Row title="Catalog" sub={`${store.productCount} products · prices in ${store.currency}`}>
                <Link className={m.btn} href="/admin">
                  Manage
                </Link>
              </Row>
              <Row title="Time zone" sub="Times on the dashboard and the daily run">
                <span className={m.val}>{store.timeZone.replace("_", " ")}</span>
              </Row>
              <Row title="Plan" sub={`1% of each negotiated sale, nothing when nothing sells · ${revenue30} from negotiations in 30 days`}>
                <Pill tone="on">Active</Pill>
              </Row>
            </div>
          </>
        )}

        {tab === "pricing" && (
          <>
            <h2 className={m.h2}>Pricing agent</h2>
            <div className={m.sec}>Started by a button today</div>
            <div className={m.card}>
              <Row title="Daily repricing" sub={lastRunLabel ? `Last run at ${lastRunLabel}` : "No run yet"}>
                <Pill tone="on">On</Pill>
              </Row>
              <Row title="Rule" sub={store.rule} />
              <Row title="Floor" sub="Production + shipping + minimum margin, per product. Buyers and the agent never see it.">
                <Link className={m.btn} href="/admin">
                  Edit floors
                </Link>
              </Row>
              <Row title="Report" sub="What changed, why, with the competitor sources">
                <Link className={m.btn} href="/admin/report">
                  Open
                </Link>
              </Row>
            </div>
          </>
        )}

        {tab === "negotiation" && (
          <>
            <h2 className={m.h2}>Negotiation</h2>
            <div className={m.sec}>On your store, 24/7</div>
            <div className={m.card}>
              <Row title="Seller agent" sub={`${store.sellerModel}, answers humans and buyer agents`}>
                <Pill tone="on">On</Pill>
              </Row>
              <Row title="Concessions first" sub="Free shipping, a bundle or a second item, then price" />
              <Row title="Claims are checked" sub="“Cheaper elsewhere” is checked live with Keenable, with the source" />
              <Row title="Payment" sub="Creem checkout at the agreed price, posted by the server">
                {store.creem === "off" ? <Pill tone="off">Not set</Pill> : <Pill tone={store.creem === "test" ? "test" : "on"}>{store.creem === "test" ? "Test mode" : "Live"}</Pill>}
              </Row>
            </div>
          </>
        )}

        {tab === "connections" && (
          <>
            <h2 className={m.h2}>Connections</h2>
            <div className={m.sec}>Services</div>
            <div className={m.card}>
              <Row title="Keenable" sub="Competitor prices and claim checks">
                {store.keenable === "live" ? <Pill tone="on">Connected</Pill> : <Pill tone="wait">Waiting for prices</Pill>}
              </Row>
              <Row title="Creem" sub="Checkout and payment webhook">
                {store.creem === "off" ? <Pill tone="off">Not set</Pill> : <Pill tone={store.creem === "test" ? "test" : "on"}>{store.creem === "test" ? "Test mode" : "Live"}</Pill>}
              </Row>
            </div>
            <div className={m.sec}>Install</div>
            <div className={m.card}>
              <Row title="Chat widget" sub={<code className={m.code}>{widget}</code>}>
                <CopyButton text={widget} />
              </Row>
              <Row title="Buyer agents (MCP)" sub={<code className={m.code}>{mcp}</code>}>
                <CopyButton text={mcp} />
              </Row>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
