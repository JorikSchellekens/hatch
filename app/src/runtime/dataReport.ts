// Tells hatchd which hatch.data collections exist and their field types
// (SPEC 6.7), so Claude reuses them. Never values or counts: the data stays
// on the phone. Sent when hatchd accepts our hello and whenever a collection
// is created (here or in the other React instance).
import * as engine from '../engine/client';
import { dataCatalog, onDataCatalogChange } from '../../../packages/kit/src/data';

let installed = false;
let windowKind: 'home' | 'app' = 'app';
let timer: ReturnType<typeof setTimeout> | null = null;

function report() {
  try {
    // `window`: hatchd prefers home to run actions with no bar (actions.runAction).
    engine.send({ type: 'data', collections: dataCatalog(), window: windowKind });
  } catch {}
}

export function installDataReport(kind: 'home' | 'app') {
  if (kind === 'home') windowKind = 'home';
  if (installed) return;
  installed = true;
  engine.onMessage((m) => {
    if (m?.type === 'hello') report();
  });
  onDataCatalogChange(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(report, 1000);
  });
}
