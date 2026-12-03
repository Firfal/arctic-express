"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatEuro, type LiveEvent, type LiveFeedResponse, type LiveItem, type LiveMessage, type LiveNegotiation, type LiveResearch, type LiveStatus } from "./feed";
import styles from "./LiveFeed.module.css";

const POLL_MS = 1000;
const TIMEOUT_MS = 4000;
const REPLY_WINDOW_MS = 35_000;

const CHANNEL: Record<LiveNegotiation["channel"], string> = { widget: "Chat widget", mcp: "MCP", webmcp: "WebMCP" };
const STATUS: Record<LiveStatus, string> = {
  open: "Negotiating",
  awaiting_payment: "Deal awaiting payment",
  paid: "Paid",
  closed: "Closed",
};

function buyerName(n: LiveNegotiation): string {
  const name = n.buyerKind === "agent" ? "Buyer agent" : "Buyer (human)";
  return n.buyerLabel ? `${name} (${n.buyerLabel})` : name;
}

function clock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return [date.getHours(), date.getMinutes()].map((part) => part.toString().padStart(2, "0")).join(":");
}

function latestActive(negotiations: LiveNegotiation[]): LiveNegotiation | null {
  let latest: LiveNegotiation | null = null;
  for (const n of negotiations) if (!latest || n.lastActivityAt > latest.lastActivityAt) latest = n;
  return latest;
}

function isToolEvent(item: LiveItem): item is LiveEvent & { kind: "mcp_connected" | "mcp_call" } {
  return item.type === "event" && (item.kind === "mcp_connected" || item.kind === "mcp_call");
}

function isChatMessage(item: LiveItem): item is LiveMessage & { role: "buyer" | "seller" } {
  return item.type === "message" && item.role !== "system";
}

// The feed has no structured offer history. Recognize explicit seller quotes,
// preferring the engine's offer sentence over any amounts in surrounding prose.
const EURO = String.raw`(?:€|EUR\b)\s*(\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?)(?!\d)`;
const STANDING_OFFER = new RegExp(String.raw`\bMy offer stands at ${EURO} per unit\b`, "i");
const DIRECT_OFFER = new RegExp(
  String.raw`\b(?:I (?:can|could) (?:do(?: it for)?|offer(?: you)?(?: \w+ (?:units?|items?) at)?|come down to|go to|meet you at|sell it for)|my (?:best )?(?:offer|price) is|best I can do is|how about)\s+${EURO}(?![.,]\d|\s+(?:off\b|less\b|discount\b|in total\b|total\b|for (?:all|both|the pair|[2-9]\d*|1\d+|two|three|four|five|six|seven|eight|nine|ten)\b))`,
  "i",
);

const PER_UNIT_OFFER = new RegExp(
  String.raw`\bI (?:can|could) offer (?:you )?\w+(?: units?| items?)? at ${EURO} (?:per (?:unit|item)|each)\b`,
  "i",
);
const BEST_PRICE = new RegExp(String.raw`${EURO}(?: (?:per unit|each))?(?: with free shipping)? is the best I can do\b`, "i");

function sellerOffer(item: LiveItem): number | null {
  if (item.type !== "message" || item.role !== "seller") return null;
  const quote = STANDING_OFFER.exec(item.text) ?? PER_UNIT_OFFER.exec(item.text)
    ?? DIRECT_OFFER.exec(item.text) ?? BEST_PRICE.exec(item.text);
  const amount = quote?.[1];
  if (!amount) return null;
  const decimals = /[.,](\d{1,2})$/.exec(amount);
  const euros = amount.slice(0, decimals?.index ?? amount.length).replace(/[.,]/g, "");
  const cents = Number(euros) * 100 + Number(decimals?.[1]?.padEnd(2, "0") ?? 0);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

function tradeOffers(n: LiveNegotiation) {
  const byMessage = new Map<string, number>();
  const steps = [{ id: "list", cents: n.listPriceCents }];
  for (const item of n.items) {
    const cents = sellerOffer(item);
    if (cents === null) continue;
    byMessage.set(item.id, cents);
    if (cents !== steps.at(-1)?.cents) steps.push({ id: item.id, cents });
  }
  return { byMessage, steps };
}

function Avatar({ party, human = false, channel }: {
  party: "buyer" | "seller";
  human?: boolean;
  channel?: string;
}) {
  return (
    <span className={styles.avatar} data-party={party} role={channel ? "img" : undefined} aria-label={channel} aria-hidden={channel ? undefined : true}>
      <svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {human ? (
          <><circle cx="12" cy="8" r="3" /><path d="M5 20v-1a7 5 0 0 1 14 0v1" /></>
        ) : party === "seller" ? (
          <path d="M4 10v10h16V10M3 10l2-6h14l2 6c0 3-4 3-4.5 0-.5 3-4 3-4.5 0-.5 3-4 3-4.5 0C7 13 3 13 3 10Zm7 10v-5h4v5" />
        ) : (
          <><rect x="4" y="7" width="16" height="13" rx="4" /><path d="M12 4v3M2 12v4m20-4v4M9 12v1m6-1v1" /></>
        )}
      </svg>
    </span>
  );
}

function Status({ status }: { status: LiveStatus }) {
  return <span className={styles.status} data-status={status}>{STATUS[status]}</span>;
}

function PriceLadder({ negotiation, steps }: {
  negotiation: LiveNegotiation;
  steps: { id: string; cents: number }[];
}) {
  const { agreedPriceCents, listPriceCents } = negotiation;
  const latest = steps.at(-1)?.cents ?? listPriceCents;
  const prices = agreedPriceCents !== null && (steps.length === 1 || latest !== agreedPriceCents)
    ? [...steps, { id: "agreed", cents: agreedPriceCents }]
    : steps;
  const savings = listPriceCents - (agreedPriceCents ?? latest);
  const percentage = listPriceCents > 0 ? (savings / listPriceCents * 100).toFixed(1).replace(/\.0$/, "") : "0";

  return (
    <div className={styles.ladder}>
      <span className={styles.ladderLabel}>Price per unit</span>
      <ol className={styles.prices} aria-label="Price progression">
        {prices.map(({ id, cents }, index) => {
          const agreed = agreedPriceCents !== null && index === prices.length - 1;
          return (
            <li className={styles.priceStep} key={id} data-agreed={agreed || undefined}>
              {index > 0 ? <span className={styles.priceArrow} aria-hidden="true">→</span> : null}
              <span>{formatEuro(cents)}</span>
              {index === 0 ? <small>list</small> : agreed ? <small>agreed</small> : null}
            </li>
          );
        })}
      </ol>
      {savings > 0 || (savings === 0 && agreedPriceCents !== null) ? (
        <span className={styles.savings}>
          {agreedPriceCents === null ? "Potential savings" : "Saved"} {formatEuro(savings)} ({percentage}%)
        </span>
      ) : null}
    </div>
  );
}

function Activity({ events }: { events: LiveEvent[] }) {
  if (events.length === 0) return null;
  return (
    <details className={styles.activity}>
      <summary>Activity ({events.reduce((count, event) => count + event.count, 0)})</summary>
      <ul className={styles.activityRows}>
        {events.map((event) => (
          <li className={styles.activityRow} key={event.id}>
            <p className={styles.activityTitle}>
              {event.title}
              {event.code ? <code className={styles.activityCode}>{event.code}</code> : null}
              {event.count > 1 ? <span>×{event.count}</span> : null}
              {event.running ? <span>In progress</span> : null}
              <time className={styles.time} dateTime={event.at}>{clock(event.at)}</time>
            </p>
            {event.detail ? <p className={styles.activityDetail}>{event.detail}</p> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

const RESEARCH_STATUS: Record<LiveResearch["status"], string> = {
  running: "Running",
  found: "Verified",
  not_found: "Unverified",
  failed: "Unverified",
  brief: "Cached · Keenable",
};

function ResearchCard({ title, research }: { title: string; research: LiveResearch }) {
  const { status, lookup, sources, reason } = research;
  const prices = sources.map((source) => source.priceCents);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const claim = [lookup?.competitorName, lookup?.claimedPriceCents != null ? formatEuro(lookup.claimedPriceCents) : null]
    .filter(Boolean).join(" · ");

  return (
    <li className={styles.research} data-status={status}>
      <div className={styles.researchHead}>
        <p className={styles.researchTitle}>
          {status === "running" ? <span className={styles.researchSpinner} aria-hidden="true" /> : null}
          {title}
        </p>
        <span className={styles.researchBadge}>{RESEARCH_STATUS[status]}</span>
      </div>
      {lookup ? (
        <>
          <p className={styles.researchStep}>Seller agent is checking: competitor claim</p>
          <p className={styles.researchQuery}>
            <strong>{lookup.operation === "fetch" ? "Page checked" : "Search query"}</strong>{" "}
            {lookup.query || "No public lookup target"}
          </p>
          {claim ? <p className={styles.researchStep}>Buyer claim · {claim}</p> : null}
        </>
      ) : null}
      {status === "brief" ? (
        <p className={styles.researchStep}>
          {sources.length} competitor {sources.length === 1 ? "price" : "prices"}
          {sources.length ? ` · ${formatEuro(low)}${low === high ? "" : ` to ${formatEuro(high)}`}` : ""}
        </p>
      ) : null}
      {reason ? <p className={styles.researchStep}>{reason}</p> : null}
      {sources.length > 0 ? (
        <ul className={styles.researchSources} aria-label="Cited sources">
          {sources.map((source, index) => {
            const domain = new URL(source.sourceUrl).hostname.replace(/^www\./, "");
            const showDomain = source.competitorName.toLowerCase().replace(/^www\./, "") !== domain;
            return (
              <li key={`${source.sourceUrl}:${index}`}>
                <a href={source.sourceUrl} target="_blank" rel="noreferrer">
                  <strong>{source.competitorName} · {formatEuro(source.priceCents)}</strong>
                  {showDomain ? <span>{domain}</span> : null}
                  <span aria-hidden="true">↗</span>
                </a>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

function ItemRow({ item, negotiation, offer }: { item: LiveItem; negotiation: LiveNegotiation; offer?: number }) {
  if (item.type === "event") {
    if (item.research) return <ResearchCard title={item.title} research={item.research} />;
    const title = item.kind === "checkout_created" && negotiation.agreedPriceCents !== null
      ? "Checkout link created by the server at the agreed price"
      : item.kind === "payment_confirmed" ? "Paid, confirmed by Creem" : item.title;
    return (
      <li className={styles.milestone} data-kind={item.kind}>
        <p className={styles.milestoneChip}>{title}</p>
        {item.kind === "claim_checked" ? (
          <p className={styles.milestoneDetail}>
            {item.detail}{" "}
            {item.link ? <a href={item.link.url} target="_blank" rel="noreferrer">{item.link.label}</a> : null}
          </p>
        ) : null}
      </li>
    );
  }
  if (item.role === "system") {
    return <li className={styles.milestone}><p className={styles.milestoneChip}>{item.text}</p></li>;
  }
  return (
    <li className={styles.message} data-role={item.role}>
      <Avatar party={item.role} human={item.role === "buyer" && negotiation.buyerKind === "human"} />
      <div className={styles.bubbleWrap}>
        <p className={styles.who}>{item.role === "buyer" ? buyerName(negotiation) : "Seller agent"}</p>
        <p className={styles.bubble}>{item.text}</p>
        <div className={styles.bubbleMeta}>
          <time className={styles.time} dateTime={item.at}>{clock(item.at)}</time>
          {offer !== undefined ? <span className={styles.offer}>Offer {formatEuro(offer)}</span> : null}
        </div>
      </div>
    </li>
  );
}

export function LiveFeed() {
  const [feed, setFeed] = useState<LiveFeedResponse | null>(null);
  const [lost, setLost] = useState(false);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [away, setAway] = useState<{ id: string; tail: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    async function poll() {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetch("/api/live", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = (await response.json()) as LiveFeedResponse;
        if (stopped) return;
        failures = 0;
        setFeed(body);
        setLost(false);
      } catch {
        if (stopped) return;
        if (++failures >= 2) setLost(true);
      } finally {
        clearTimeout(timeout);
        if (!stopped) timer = setTimeout(poll, POLL_MS);
      }
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  const negotiations = feed?.negotiations ?? [];
  const pinned = negotiations.find((n) => n.id === pinnedId) ?? null;
  const selected = pinned ?? latestActive(negotiations);
  const selectedId = selected?.id ?? null;
  const activity = selected?.items.filter(isToolEvent) ?? [];
  const thread = selected?.items.filter((item) => !isToolEvent(item)) ?? [];
  const offers = selected ? tradeOffers(selected) : null;
  const lastMessage = thread.findLast(isChatMessage);
  const typing = !lost && selected?.status === "open" && lastMessage?.role === "buyer"
    && Date.parse(feed?.generatedAt ?? "") - Date.parse(lastMessage.at) < REPLY_WINDOW_MS;
  const lastItem = thread.at(-1);
  const tail = lastItem ? `${lastItem.id}:${lastItem.type === "event" ? lastItem.research?.status ?? "" : ""}` : "";
  const itemCount = thread.length;

  // A new thread starts at its newest line.
  useLayoutEffect(() => {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selectedId]);

  // New messages stay in view unless the viewer scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [itemCount, tail, typing]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = atBottom;
    if (atBottom) setAway(null);
    else if (selectedId && away?.id !== selectedId) setAway({ id: selectedId, tail });
  }

  function jumpToLatest() {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    setAway(null);
    el.scrollTop = el.scrollHeight;
  }

  const unseen = away !== null && away.id === selectedId && away.tail !== tail;

  return (
    <main className={styles.page}>
      <header className={styles.bar}>
        <p className={styles.brand}>Arctic Express <span>Live negotiations</span></p>
        <p className={styles.link} data-lost={lost} role="status">
          <span className={styles.dot} aria-hidden="true" />
          {lost ? "Connection lost. Retrying…" : feed ? "Live" : "Connecting…"}
        </p>
      </header>

      {feed && negotiations.length === 0 ? (
        <section className={styles.empty}>
          <h1>Waiting for the first negotiation</h1>
          <p>It appears here by itself as soon as a buyer opens the chat widget or a buyer agent connects over MCP.</p>
        </section>
      ) : null}

      {selected && offers ? (
        <div className={styles.split}>
          <nav className={styles.list} aria-label="Negotiations">
            <p className={styles.listTitle}>
              {negotiations.length} {negotiations.length === 1 ? "negotiation" : "negotiations"}
            </p>
            <ul>
              {negotiations.map((n) => {
                const last = n.items.findLast(isChatMessage);
                const price = n.agreedPriceCents ?? tradeOffers(n).steps.at(-1)?.cents ?? n.listPriceCents;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      className={styles.row}
                      aria-current={n.id === selectedId ? "true" : undefined}
                      onClick={() => setPinnedId(n.id)}
                    >
                      <span className={styles.rowLead}>
                        <Avatar party="buyer" human={n.buyerKind === "human"} channel={CHANNEL[n.channel]} />
                        <span className={styles.rowProduct}>{n.productName}</span>
                        {n.id === pinnedId ? <span className={styles.pinMark}>Pinned</span> : null}
                      </span>
                      <span className={styles.rowPrice}>{formatEuro(price)}</span>
                      <span className={styles.rowBottom}>
                        <span className={styles.rowMeta}>{last?.text ?? "Waiting for a message"}</span>
                        <Status status={n.status} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <section className={styles.thread} aria-label="Selected negotiation">
            <header className={styles.threadHead}>
              <div className={styles.threadHeading}>
                <h1 className={styles.title}>{selected.productName}</h1>
                <div className={styles.matchup}>
                  <span className={styles.party} data-party="buyer">
                    <Avatar party="buyer" human={selected.buyerKind === "human"} />
                    <span>{buyerName(selected)}</span>
                  </span>
                  <span className={styles.versus} aria-hidden="true">↔</span>
                  <span className={styles.party} data-party="seller"><Avatar party="seller" /> Seller agent</span>
                </div>
              </div>
              <div className={styles.headRight}>
                <Status status={selected.status} />
                <button
                  type="button"
                  className={styles.pin}
                  aria-pressed={pinned !== null}
                  onClick={() => setPinnedId(pinned ? null : selected.id)}
                >
                  {pinned ? "Pinned · Follow latest" : "Pin this negotiation"}
                </button>
              </div>
            </header>
            <PriceLadder negotiation={selected} steps={offers.steps} />
            <Activity key={selected.id} events={activity} />

            <div className={styles.scroll} ref={scroller} onScroll={onScroll} role="log" aria-label="Negotiation conversation">
              {thread.length === 0 ? (
                <p className={styles.quiet}>Waiting for the first message.</p>
              ) : (
                <ol className={styles.items}>
                  {thread.map((item) => (
                    <ItemRow key={item.id} item={item} negotiation={selected} offer={offers.byMessage.get(item.id)} />
                  ))}
                  {typing ? (
                    <li className={styles.typing}>
                      <Avatar party="seller" />
                      <span>Seller agent is typing…</span>
                      <span className={styles.typingDots} aria-hidden="true"><span /><span /><span /></span>
                    </li>
                  ) : null}
                </ol>
              )}
            </div>

            {unseen ? (
              <button type="button" className={styles.jump} onClick={jumpToLatest}>New messages · Jump to latest</button>
            ) : null}
          </section>
        </div>
      ) : null}
    </main>
  );
}
