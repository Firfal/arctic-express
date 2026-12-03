"use client";

/**
 * OWNER: issue #36. The live feed, made to be read from the back of a room.
 * Left: every negotiation, newest first. Right: one negotiation as a thread,
 * messages and the recorded events between them. It follows the most recently
 * active negotiation unless the viewer pins one. Polls GET /api/live.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatEuro, type LiveEvent, type LiveFeedResponse, type LiveItem, type LiveNegotiation, type LiveStatus } from "./feed";
import styles from "./LiveFeed.module.css";

const POLL_MS = 1000;
const TIMEOUT_MS = 4000;

const CHANNEL: Record<LiveNegotiation["channel"], string> = { widget: "Chat widget", mcp: "MCP", webmcp: "WebMCP" };
const STATUS: Record<LiveStatus, string> = {
  open: "Negotiating",
  awaiting_payment: "Deal, awaiting payment",
  paid: "Paid",
  closed: "Closed",
};

function buyerName(n: LiveNegotiation): string {
  const kind = n.buyerKind === "agent" ? "AI agent" : "Human";
  return n.buyerLabel ? `${kind} · ${n.buyerLabel}` : kind;
}

function clock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => part.toString().padStart(2, "0")).join(":");
}

function ago(iso: string, nowIso: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(iso)) / 1000));
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  return `${Math.floor(seconds / 3600)} h ago`;
}

function latestActive(negotiations: LiveNegotiation[]): LiveNegotiation | null {
  let latest: LiveNegotiation | null = null;
  for (const n of negotiations) if (!latest || n.lastActivityAt > latest.lastActivityAt) latest = n;
  return latest;
}

function EventRow({ item }: { item: LiveEvent }) {
  return (
    <li className={styles.event} data-kind={item.kind}>
      <time className={styles.time} dateTime={item.at}>
        {clock(item.at)}
      </time>
      <div className={styles.eventBody}>
        <p className={styles.eventTitle}>
          {item.title}
          {item.code ? <code className={styles.code}>{item.code}</code> : null}
          {item.count > 1 ? <span className={styles.count}>{item.count} times</span> : null}
          {item.running ? <span className={styles.count}>in progress</span> : null}
        </p>
        {item.detail || item.link ? (
          <p className={styles.eventDetail}>
            {item.detail}
            {item.link ? (
              <>
                {item.detail ? " " : null}
                <a href={item.link.url} target="_blank" rel="noreferrer">
                  {item.link.label}
                </a>
              </>
            ) : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}

function ItemRow({ item, buyer }: { item: LiveItem; buyer: string }) {
  if (item.type === "event") return <EventRow item={item} />;
  if (item.role === "system") {
    return (
      <li className={styles.event} data-kind="note">
        <time className={styles.time} dateTime={item.at}>
          {clock(item.at)}
        </time>
        <div className={styles.eventBody}>
          <p className={styles.eventDetail}>{item.text}</p>
        </div>
      </li>
    );
  }
  return (
    <li className={styles.message} data-role={item.role}>
      <time className={styles.time} dateTime={item.at}>
        {clock(item.at)}
      </time>
      <div className={styles.bubbleWrap}>
        <p className={styles.who}>{item.role === "buyer" ? buyer : "Seller agent"}</p>
        <p className={styles.bubble}>{item.text}</p>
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
        // One slow answer is not an outage: say it after two misses in a row.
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
  const pinned = pinnedId ? (negotiations.find((n) => n.id === pinnedId) ?? null) : null;
  const selected = pinned ?? latestActive(negotiations);
  const selectedId = selected?.id ?? null;
  const itemCount = selected?.items.length ?? 0;
  const lastItem = selected?.items.at(-1);
  const tail = lastItem ? `${lastItem.id}:${lastItem.type === "event" ? `${lastItem.count}${lastItem.running}` : ""}` : "";

  // A new thread starts at its newest line.
  useLayoutEffect(() => {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selectedId]);

  // New lines stay in view unless the viewer scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [itemCount, tail]);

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

  // Something arrived since the viewer scrolled up in this thread.
  const unseen = away !== null && away.id === selectedId && away.tail !== tail;

  const now = feed?.generatedAt ?? "";
  const buyer = selected ? buyerName(selected) : "";

  return (
    <main className={styles.page}>
      <header className={styles.bar}>
        <p className={styles.brand}>
          Arctic Express <span>Live negotiations</span>
        </p>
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

      {negotiations.length > 0 ? (
        <div className={styles.split}>
          <nav className={styles.list} aria-label="Negotiations">
            <p className={styles.listTitle}>
              {negotiations.length} {negotiations.length === 1 ? "negotiation" : "negotiations"}
            </p>
            <ul>
              {negotiations.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={styles.row}
                    aria-current={n.id === selectedId ? "true" : undefined}
                    onClick={() => setPinnedId(n.id)}
                  >
                    <span className={styles.rowTop}>
                      <span className={styles.rowProduct}>{n.productName}</span>
                      <span className={styles.rowAgo}>{ago(n.lastActivityAt, now)}</span>
                    </span>
                    <span className={styles.rowMeta}>
                      {CHANNEL[n.channel]} · {buyerName(n)}
                    </span>
                    <span className={styles.status} data-status={n.status}>
                      {STATUS[n.status]}
                      {n.agreedPriceCents !== null ? ` · ${formatEuro(n.agreedPriceCents)}` : ""}
                      {n.id === pinnedId ? <span className={styles.pinMark}>Pinned</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          {selected ? (
            <section className={styles.thread} aria-label="Selected negotiation">
              <header className={styles.threadHead}>
                <div>
                  <h1 className={styles.title}>{selected.productName}</h1>
                  <p className={styles.sub}>
                    {CHANNEL[selected.channel]} · {buyer} · list price {formatEuro(selected.listPriceCents)}
                  </p>
                </div>
                <div className={styles.headRight}>
                  <p className={styles.status} data-status={selected.status} data-size="large">
                    {STATUS[selected.status]}
                    {selected.agreedPriceCents !== null ? ` · ${formatEuro(selected.agreedPriceCents)}` : ""}
                  </p>
                  <button
                    type="button"
                    className={styles.pin}
                    aria-pressed={pinned !== null}
                    onClick={() => setPinnedId(pinned ? null : selected.id)}
                  >
                    {pinned ? "Pinned. Follow latest" : "Pin this negotiation"}
                  </button>
                </div>
              </header>

              <div className={styles.scroll} ref={scroller} onScroll={onScroll}>
                {selected.items.length === 0 ? (
                  <p className={styles.quiet}>Negotiation opened. Waiting for the first message.</p>
                ) : (
                  <ol className={styles.items}>
                    {selected.items.map((item) => (
                      <ItemRow key={item.id} item={item} buyer={buyer} />
                    ))}
                  </ol>
                )}
              </div>

              {unseen ? (
                <button type="button" className={styles.jump} onClick={jumpToLatest}>
                  New activity. Jump to latest
                </button>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}
