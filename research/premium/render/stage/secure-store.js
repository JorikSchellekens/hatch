// Stage stand-in for expo-secure-store (its web build has none): kept for one page, seeded by the scene.
const kept = globalThis.__SCENE?.whatsNew ? { 'hatch.onboarded.v1': '1' } : {};
export const getItem = (k) => kept[k] ?? null;
export const setItem = (k, v) => { kept[k] = v; };
export const getItemAsync = async (k) => getItem(k);
export const setItemAsync = async (k, v) => setItem(k, v);
export const deleteItemAsync = async (k) => { delete kept[k]; };
