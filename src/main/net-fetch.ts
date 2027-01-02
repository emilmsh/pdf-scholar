// The fetch the AI answers go through: Chromium's network stack, the one the
// extension's requests already use, rather than Node's. Node's gives up by
// itself after 300 seconds with no bytes, before the answer and inside it, and
// offers no way to say otherwise without a dependency - a model on the reader's
// own machine can be quiet for longer than that over a long document. How long
// to wait is the app's own decision (shared/ai-liveness.ts).
//
// Nothing of the browser comes along: no cookies kept or sent, no cache, and
// not its user agent or languages either, which would tell every provider the
// reader's system. (Chromium refuses a handful of ports as unsafe, 6000 and
// 10080 among them; no model server we know of uses one.)
import { net } from 'electron'

export const netFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers)
  if (!headers.has('user-agent')) headers.set('user-agent', 'node')
  if (!headers.has('accept-language')) headers.set('accept-language', '*')
  return net.fetch(input instanceof URL ? input.href : (input as string | Request), {
    ...init,
    headers,
    credentials: 'omit',
    cache: 'no-store'
  })
}
