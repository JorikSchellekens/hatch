// Home's code, also in the first second of a new phone. The APK carries home ready built
// (DefaultApps.kt puts it in place), so home never waits for the engine or the network; only
// that copy may still be on its way when home is opened. Then: finish it, and read again.
export async function readBuilt(read: () => Promise<string>, putInPlace: () => Promise<unknown>): Promise<string> {
  try {
    return await read();
  } catch {
    await putInPlace();
    return read();
  }
}
