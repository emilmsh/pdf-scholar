// The read-aloud session gate (useReadAloud.ts): startReadAloud awaits text
// extraction, and anything that happens in that gap — stop, a tab switch, a
// second start, unmount — must invalidate the late continuation. Keeping the
// counter and the active flag in one small pure object makes that race
// testable without a speech engine (scripts/test-read-aloud.mjs).
export interface ReadRunGate {
  /** Bumped by every start, stop and unmount */
  token: number
  /** Whether this tab is still the visible one */
  active: boolean
}

/** Begin a run and return its token. The caller re-checks it after every await. */
export function beginReadRun(gate: ReadRunGate): number {
  return ++gate.token
}

/** Stop/tab switch/unmount: no token handed out before this call is current. */
export function invalidateReadRun(gate: ReadRunGate): void {
  gate.token++
}

/** May the continuation that owns `token` still create a session and speak? */
export function readRunIsCurrent(gate: ReadRunGate, token: number): boolean {
  return gate.active && gate.token === token
}

/** Identity check for a delayed utterance/highlight: a new session is a
 *  different object, so a late callback from the old one must do nothing. */
export function sameReadSession(current: unknown, session: unknown): boolean {
  return current === session
}
