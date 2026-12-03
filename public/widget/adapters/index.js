// The only place the UI learns which backend it talks to.
//
// Every adapter implements the same three functions (see docs/widget.md):
//   start(ctx)                         -> { negotiationId, product, events }
//   send(ctx, input, onEvent)          -> resolves when the seller's turn is over
//   subscribe(ctx, getCursor, onEvent) -> stop()   (paid state, messages from elsewhere)
import { httpAdapter } from './http.js';
import { mockAdapter } from './mock.js';

export function createAdapter(kind) {
  if (kind === 'mock') return mockAdapter;
  if (kind !== 'auto') return httpAdapter;
  // "auto": the real API, or the mock while the negotiation route still answers
  // 501 not_implemented. Any other failure is shown as an error, never masked.
  let active = httpAdapter;
  return {
    get name() { return active.name; },
    async start(ctx) {
      try {
        return await httpAdapter.start(ctx);
      } catch (err) {
        if (err.code !== 'not_implemented') throw err;
        active = mockAdapter;
        return mockAdapter.start(ctx);
      }
    },
    send: (...args) => active.send(...args),
    subscribe: (...args) => active.subscribe(...args)
  };
}
