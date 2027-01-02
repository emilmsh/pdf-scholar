// Whether the connection an answer is waited for on is ALIVE - judged by any
// byte off the wire, never by text, and never by how long the question has
// taken. A reasoning model can think for minutes in silence, and a model on
// the reader's own machine can spend as long reading a long document: both are
// working. What tells them from a dead connection is the traffic under the
// answer - the thinking events, and the keep-alives (Anthropic's `ping`,
// OpenRouter's SSE comments) no parser hands on. So the bytes are counted here,
// at the one place every provider path passes: its `fetch`.
//
// The time since the last byte has two uses. The reader is told after
// SILENCE_HINT_S (useAiWait.ts), and a HOSTED service that has sent nothing for
// SILENCE_LIMIT_MS is given up on. The reader's own address never is: a local
// server sends nothing at all until it has read the whole prompt.

/** Seconds of silence before the reader is told of it */
export const SILENCE_HINT_S = 60
/** Silence after which a hosted service is given up on */
export const SILENCE_LIMIT_MS = 10 * 60_000
/** At most one sign of life a second goes to the window: it crosses a process
 *  boundary, and for the extension's ChatGPT plan a pipe besides */
export const ALIVE_EVERY_MS = 1000

/** `base`, with `onAlive` called for the response's arrival and for every
 *  piece of its body */
export function watchedFetch(base: typeof fetch, onAlive: () => void): typeof fetch {
  return async (input, init) => {
    const response = await base(input, init)
    onAlive()
    if (!response.body) return response
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          onAlive()
          controller.enqueue(chunk)
        }
      })
    )
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    })
  }
}

/** `call`, over the moment it stops being worth waiting for: the caller's own
 *  abort, or `limitMs` with no sign of life (null = no limit). The answer comes
 *  at once either way, also from a transport that ignores its abort signal. */
export async function whileAlive<T>(opts: {
  signal: AbortSignal
  limitMs: number | null
  call: (signal: AbortSignal, alive: () => void) => Promise<T>
  aborted: T
  silent: T
}): Promise<T> {
  if (opts.signal.aborted) return opts.aborted
  const inner = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let end: (result: T) => void = () => {}
  const ended = new Promise<T>((resolve) => {
    end = (result) => {
      resolve(result)
      inner.abort()
    }
  })
  const alive = (): void => {
    if (opts.limitMs === null || inner.signal.aborted) return
    clearTimeout(timer)
    timer = setTimeout(() => end(opts.silent), opts.limitMs)
  }
  const onAbort = (): void => end(opts.aborted)
  opts.signal.addEventListener('abort', onAbort, { once: true })
  alive()
  try {
    return await Promise.race([ended, opts.call(inner.signal, alive)])
  } finally {
    clearTimeout(timer)
    opts.signal.removeEventListener('abort', onAbort)
    inner.abort()
  }
}
