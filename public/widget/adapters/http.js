// HTTP adapter: the widget's side of the proposed negotiation API (docs/widget.md).
// If the shared contract (issue #11) lands with different routes or field names,
// this file is the only one to change.

const POLL_MS = 2000;

function body(ctx, extra) {
  return JSON.stringify({
    websiteId: ctx.websiteId,
    sessionId: ctx.sessionId,
    productId: ctx.productId,
    pageUrl: ctx.pageUrl,
    ...extra
  });
}

async function fail(res) {
  let detail = '';
  try { detail = (await res.json()).error || ''; } catch { /* not JSON */ }
  throw new Error(detail || `Request failed (${res.status})`);
}

// Server-sent events: one JSON event per "data:" line.
async function readEventStream(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop();
    for (const chunk of chunks) {
      const data = chunk.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      if (!data || data === '[DONE]') continue;
      try { onEvent(JSON.parse(data)); } catch { /* skip a malformed event */ }
    }
    if (done) return;
  }
}

export const httpAdapter = {
  name: 'http',

  async start(ctx) {
    const res = await fetch(`${ctx.apiUrl}/negotiations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body(ctx, { product: ctx.productHint, channel: ctx.channel })
    });
    if (!res.ok) await fail(res);
    return res.json();
  },

  async send(ctx, input, onEvent) {
    const res = await fetch(`${ctx.apiUrl}/negotiations/${encodeURIComponent(ctx.negotiationId)}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream, application/json' },
      body: body(ctx, { input })
    });
    if (!res.ok) await fail(res);
    if ((res.headers.get('content-type') || '').includes('text/event-stream')) {
      await readEventStream(res, onEvent);
    } else {
      const data = await res.json();
      (data.events || []).forEach(onEvent);
    }
  },

  subscribe(ctx, getCursor, onEvent) {
    let stopped = false;
    let timer;
    const tick = async () => {
      try {
        const url = `${ctx.apiUrl}/negotiations/${encodeURIComponent(ctx.negotiationId)}/events?after=${getCursor()}`;
        const res = await fetch(url);
        if (res.ok) ((await res.json()).events || []).forEach(onEvent);
      } catch { /* offline for a moment: try again on the next tick */ }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }
};
