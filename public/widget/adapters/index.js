// The only place the UI learns which backend it talks to.
//
// Every adapter implements the same three functions (see docs/widget.md):
//   start(ctx)                        -> { negotiationId, product, events }
//   send(ctx, input, onEvent)         -> resolves when the seller's turn is over
//   subscribe(ctx, getCursor, onEvent)-> stop()   (payment status, agent messages)
import { httpAdapter } from './http.js';
import { mockAdapter } from './mock.js';

export function createAdapter(kind) {
  return kind === 'mock' ? mockAdapter : httpAdapter;
}
