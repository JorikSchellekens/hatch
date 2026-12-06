// A seam between the kit and the host's usage recorder (SPEC 4.4 "Usage").
// Kit components report screens (AppBar titles) and scroll depth (Screen)
// here; the host sets the sink (app/src/runtime/usage.ts). With no sink
// (tests, received apps) every call is a no-op.
// Not exported from the kit's index: host code imports this file directly.

export type UsageSink = {
  screen(appId: string, name: string): void;
  scroll(appId: string, depth: number): void;
  tap(appId: string, key: string, label: string): void;
};

let sink: UsageSink | null = null;

export function setUsageSink(s: UsageSink | null) {
  sink = s;
}

export function reportScreen(appId: string | null, name: string) {
  if (appId && sink && name) sink.screen(appId, name);
}

export function reportScroll(appId: string | null, depth: number) {
  if (appId && sink) sink.scroll(appId, depth);
}

export function reportTap(appId: string | null, key: string, label: string) {
  if (appId && sink) sink.tap(appId, key, label);
}
