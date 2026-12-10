// Home search through the Hatch bar (SPEC 3.2, LAUNCHER_FEATURES "Clashes" 3).
// The bar emits its typed text on the bus as 'bar:query' (payload: string, ''
// when typing ends) and calls interceptSubmit before sending a prompt. The
// home host installs a handler here; when it returns true (for example an
// exact app name was launched), the bar clears and sends nothing.
type Handler = (text: string, appId: string | null, input: 'text' | 'voice') => boolean;

let handler: Handler | null = null;

/** Installed by the home host. Returns a function that removes it. */
export function setSubmitInterceptor(fn: Handler | null): () => void {
  handler = fn;
  return () => {
    if (handler === fn) handler = null;
  };
}

/** Called by the Hatch bar on submit. True means "handled, do not prompt". */
export function interceptSubmit(text: string, appId: string | null, input: 'text' | 'voice' = 'text'): boolean {
  if (!handler) return false;
  try {
    return handler(text, appId, input) === true;
  } catch (e) {
    console.warn('[hatch] bar submit interceptor threw', e);
    return false;
  }
}
