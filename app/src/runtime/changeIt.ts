// "Change it" (home menu). Pure, so it runs under `bun test`.

/**
 * The person's own app opens at once with its bar for typing. One from someone else is locked:
 * Android asks first (Unlock.kt), and only a yes, after which it is their own, opens it.
 */
export function changeIt(id: string, by: { received(id: string): boolean; unlock(id: string): Promise<boolean>; open(id: string): boolean }): boolean {
  if (!by.received(id)) return by.open(id);
  by.unlock(id).then((yes) => yes && by.open(id), () => {});
  return true;
}
