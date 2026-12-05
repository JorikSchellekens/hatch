// In-instance event bus shared by every mini-app in the shared runtime.
type Fn = (payload: any) => void;
const listeners = new Map<string, Set<Fn>>();

export function on(event: string, fn: Fn): () => void {
  let set = listeners.get(event);
  if (!set) listeners.set(event, (set = new Set()));
  set.add(fn);
  return () => set!.delete(fn);
}

export function emit(event: string, payload?: unknown) {
  listeners.get(event)?.forEach((fn) => {
    try {
      fn(payload);
    } catch (e) {
      console.warn('[hatch] listener for', event, 'threw', e);
    }
  });
}
