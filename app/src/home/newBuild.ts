/**
 * Whether an engine message means home may have a build it has not seen. "bundled": it was just written.
 * "hello" (the engine is reached): it may have been written before that, so a fallback home that is there
 * because home did not load looks again. Not after a crash loop: only a new build gets a fresh chance then.
 */
export const maybeNewBuild = (m: { type?: string; appId?: string }, appId: string, fallback: string | null) =>
  (m.type === 'bundled' && m.appId === appId) || (m.type === 'hello' && (fallback === 'load' || fallback === 'render'));
