// `hatch.launcher` (SPEC 3.1): the launcher APIs for the `home` mini-app, and
// for any other app that wants to be launcher-like. A thin layer over the
// native HatchLauncher module, plus mini-app helpers that go through the
// runtime and the hatchd protocol (history, restore, make). sdk/hatch.d.ts
// declares the same shape.
import HatchLauncher, { type Rect } from '../../../modules/hatch-launcher';
import { offset } from '../glass/offset';
import { hatchEngine } from '../onboarding/engineStatus';
import { openSetup } from '../onboarding/open';
import { ENGINE_COMPONENTS, ENGINE_NOTICE } from '../engine/licenses';
import HatchRuntime from '../../../modules/hatch-runtime';
import { HatchGrants, HatchShare } from '../../../modules/hatch-runtime/sharing';
import * as engine from '../engine/client';
import { emit, on as onBus } from './bus';
import { changeIt } from './changeIt';
import { setSubmitInterceptor } from './barSearch';
import { changeAndroidApp, hook as hookAndroidTurns, originalOf, rememberApps } from './androidTurn';
import { searchSuggestion } from '../../../packages/kit/src/searchSuggestion';
import { statusOpened } from '../../../packages/kit/src/appStatus';
import { appRules } from '../../../packages/kit/src/rules';

/** app.json `share` of an app from someone else (SharedApps.kt). */
type Share = { stopped?: unknown; forked?: unknown };

export type MiniApp = {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  ready: boolean;
  origin: 'local' | 'received';
  from: string | null;
  /** Added from a link or a group whose sharing stopped: it keeps working, no more updates. */
  noUpdates: boolean;
  /** Changes when the generated icon would (app.json, icon.svg, home/ui.json icons). */
  iconStamp: string | null;
  /**
   * For an app added from a share link: the link's id (the 16 hex after /a/), so
   * an app can tell "I already have the app behind this link" without names.
   */
  shareId: string | null;
};

const EVENTS = {
  appsChanged: 'onAppsChanged',
  shortcutsChanged: 'onShortcutsChanged',
  notificationCounts: 'onNotificationCounts',
  media: 'onMediaChanged',
  colorsChanged: 'onColorsChanged',
  homePressed: 'onHomePressed',
  homeShown: 'onHomeShown',
  pinRequest: 'onPinRequest',
  alarm: 'onAlarmChanged',
  battery: 'onBatteryChanged',
  widgetsRestored: 'onWidgetsRestored',
} as const;

/** Bus events the host raises for the home app (in-instance, not native). */
const BUS = {
  homeBack: 'home:back',
  layoutChanged: 'home:layoutChanged',
  miniAppsChanged: 'home:miniAppsChanged',
  query: 'bar:query',
} as const;

export type LauncherEvent = keyof typeof EVENTS | keyof typeof BUS;

function native() {
  if (!HatchLauncher) throw new Error('The launcher is not available in this version of Hatch');
  return HatchLauncher;
}

function shareIdOf(share: unknown): string | null {
  const id = share && typeof share === 'object' ? (share as { id?: unknown }).id : null;
  return typeof id === 'string' && /^[0-9a-f]{16}$/.test(id) ? id : null;
}

async function listMiniApps(): Promise<MiniApp[]> {
  const apps = await HatchRuntime.listApps();
  return apps
    .filter((a) => a.id !== 'home')
    .map((a) => {
      let m: Record<string, unknown> = {};
      try {
        m = a.manifest ? JSON.parse(a.manifest) : {};
      } catch {}
      return {
        id: a.id,
        name: typeof m.name === 'string' ? m.name : a.id,
        color: typeof m.color === 'string' ? m.color : null,
        icon: typeof m.icon === 'string' ? m.icon : null,
        ready: a.hasBundle,
        origin: a.received ? 'received' : 'local',
        from: typeof m.from === 'string' ? m.from : null,
        noUpdates: a.received && !!(m.share && typeof m.share === 'object' && ((m.share as Share).stopped === true || (m.share as Share).forked === true)),
        iconStamp: a.iconStamp ?? null,
        shareId: shareIdOf(m.share),
      } as MiniApp;
    });
}

async function automationItems() {
  const list = await appRules('home').listAll();
  return list.map((r) => ({ id: r.key, name: r.name, on: r.on, when: r.whenText, trigger: r.when.type, app: r.app }));
}

let watching = false;
/**
 * Raises miniAppsChanged in this React instance when an app was made, changed, removed,
 * or added from a link or a file. Once per instance: the bus does not cross instances.
 */
export function watchMiniApps() {
  if (watching) return;
  watching = true;
  engine.onMessage((m) => {
    if (m.appId !== 'home' && (m.type === 'appCreated' || m.type === 'appReady' || m.type === 'done' || m.type === 'restored' || m.type === 'appRemoved' || m.type === 'iconChanged' || (m.type === 'error' && m.removed))) {
      emit(BUS.miniAppsChanged, m.appId ?? null);
    }
    // One request changed several apps (apps: [...]): the others changed too.
    if ((m.type === 'done' || m.type === 'restored') && Array.isArray(m.apps)) {
      for (const other of m.apps) if (other !== m.appId && other !== 'home') emit(BUS.miniAppsChanged, other);
    }
  });
  HatchShare.addListener('onAppsChanged', (e) => emit(BUS.miniAppsChanged, e?.appId ?? null));
}

export function createLauncher() {
  // Changes to Android apps run as turns in this instance (Android's install answers, Stop, Undo).
  hookAndroidTurns();
  return {
    appCopies: {
      acknowledged: (pkg: string) => native().appCopyAcknowledged(pkg),
      acknowledge: (pkg: string) => native().acknowledgeAppCopy(pkg),
      refusal: (pkg: string) => native().appCopyRefusal(pkg),
      /**
       * Changes an ordinary Android app (its copy) as a normal turn: the bar shows it, home is
       * never blocked (runtime/androidTurn.ts). Returns the turn's requestId at once.
       */
      change: (pkg: string, name: string, text: string, user?: number) => {
        if (hatchEngine.status().engine !== 'v2') throw new Error('Hatch can’t change Android apps on this phone.');
        return changeAndroidApp({ pkg: originalOf(pkg), name, text, user, from: null });
      },
      install: (pkg: string) => native().installAppCopy(pkg, null, null),
      revert: (pkg: string) => native().revertAppCopy(pkg),
      redo: (pkg: string) => native().redoAppCopy(pkg),
      dictate: () => native().dictateAppCopy(),
    },
    /**
     * The Hatch bubble over Android apps (native Bubble.kt). Off until the person turns it
     * on; it needs Display over other apps and Usage access, which they grant in Android
     * Settings (overlaySettings, usageSettings).
     */
    bubble: {
      status: () => native().bubbleStatus(),
      setOn: (on: boolean) => native().setBubbleOn(on),
      showEverywhere: () => native().showBubbleEverywhere(),
      overlaySettings: () => native().openOverlaySettings(),
      usageSettings: () => native().openUsageAccess(),
    },
    apps: {
      list: async (opts?: { all?: boolean }) => {
        const rows = await native().listApps(opts ?? null);
        if (!opts?.all) rememberApps(rows);
        return rows;
      },
      icon: (pkg: string, opts?: Parameters<NonNullable<typeof HatchLauncher>['icon']>[1]) => native().icon(pkg, opts ?? null),
      launch: (pkg: string, opts?: { activity?: string; user?: number; rect?: Rect | null }) => {
        // Opened by any route: a changed Android app's ready or needs line goes, as for Hatch apps.
        statusOpened(engine.androidAppId(originalOf(pkg)));
        return native().launch(pkg, opts ?? null);
      },
      shortcuts: (pkg: string, opts?: { user?: number; size?: number; shape?: string }) => native().shortcuts(pkg, opts ?? null),
      launchShortcut: (pkg: string, id: string, opts?: { user?: number; rect?: Rect | null }) => native().launchShortcut(pkg, id, opts ?? null),
      pinShortcut: (pkg: string, id: string, pinned: boolean, user?: number) => native().pinShortcut(pkg, id, pinned, user ?? null),
      info: (pkg: string, opts?: { activity?: string; user?: number; rect?: Rect | null }) => native().appInfo(pkg, opts ?? null),
      uninstall: (pkg: string, user?: number) => native().uninstall(pkg, user ?? null),
    },
    miniApps: {
      list: listMiniApps,
      /** The generated icon: the same PNG Recents shows (DESIGN 8). `size` in px. */
      icon: (id: string, sizePx: number) => HatchRuntime.appIcon(id, Math.round(sizePx)),
      open: (id: string, opts?: { name?: string; color?: string; rect?: Rect | null }) => {
        if (HatchLauncher) return HatchLauncher.launchMiniApp(id, opts ?? null);
        HatchRuntime.openApp(id, opts?.name ?? null, opts?.color ?? null);
        return true;
      },
      delete: async (id: string) => {
        // Through hatchd first: the removal is a commit, so "Bring back" can undo it.
        const viaEngine = await engine.removeApp(id).catch(() => null);
        const ok = viaEngine?.ok ? true : await native().deleteMiniApp(id);
        emit(BUS.miniAppsChanged, id);
        // Its ready or needs line goes with it.
        if (ok) engine.dismissStatus(id);
        return ok;
      },
      /** What was asked, newest first. */
      history: async (id: string) => (await engine.history(id)) ?? [],
      /** "Go back to here": puts the app back to how it was at `commit`. */
      restore: (id: string, commit: string) => {
        engine.restoreTo(id, commit);
      },
      /**
       * "Change it": opens the app with its Hatch bar already in typing mode (it talks to that app).
       * An app from someone else is locked: Android asks first, and with a yes it is the person's own.
       */
      changeIt: (id: string, rect?: Rect | null) =>
        changeIt(id, {
          received: (x) => HatchGrants.receivedInfo(x) !== null,
          unlock: (x) => HatchGrants.unlock(x),
          open: (x) => {
            if (HatchLauncher) return HatchLauncher.launchMiniApp(x, { bar: 'typing', rect: rect ?? null });
            HatchRuntime.openAppWith(x, { bar: 'typing' });
            return true;
          },
        }),
      /** The app's own place on the sheet: its past, its people, what it can use. */
      showHistory: (id: string, name?: string) => emit('place:open', { appId: id, name: name ?? id }),
      /** "Improve my apps overnight" (SPEC 4.4), kept by hatchd in /sdcard/Hatch/improve.json. */
      improveOvernight: async () => (await engine.improveSettings())?.nightly ?? true,
      setImproveOvernight: async (on: boolean) => (await engine.improveSettings({ nightly: on }))?.nightly ?? on,
      /**
       * Every app's rules (SPEC 6.9), from Android (works with the engine stopped). The
       * Automations app has the full view (hatch.automations); this is the short list.
       */
      automations: async () => automationItems(),
      setAutomationOn: async (id: string, on: boolean) => {
        await appRules('home').setEnabled(id, on);
        return automationItems();
      },
      /** "Permissions": what the app may use (health, calendar, ...), and taking it back. Hatch's own screens only. */
      permissions: async (id: string) => {
        const app = (await HatchRuntime.listApps()).find((a) => a.id === id);
        emit('place:open', { to: 'uses', appId: id, name: app?.manifest ? (JSON.parse(app.manifest).name ?? id) : id });
        return true;
      },
    },
    /** "Make: <text>": starts a new app from the home screen, shown in the home bar. */
    // Homes from before the Ask row call make() for questions too: route those like ask().
    make: (text: string) => (searchSuggestion(text).kind === 'ask' ? engine.ask(text, null) : engine.ask(text, null, 'new')),
    /** "Ask: <text>": questions and automations from home, routed by hatchd (no forced new app). */
    ask: (text: string) => engine.ask(text, null),
    engine: {
      info: () => {
        const st = hatchEngine.status();
        return { engine: st.engine, phase: st.phase, fellBack: st.fellBack, fallback: st.fallback, claudeVersion: st.claudeVersion };
      },
      licences: () => ({ notice: ENGINE_NOTICE, components: ENGINE_COMPONENTS.map((c) => ({ ...c })) }),
    },
    widgets: {
      providers: () => native().widgetProviders(),
      preview: (provider: string, user?: number, maxSizePx = 512) => native().widgetPreview(provider, user ?? null, maxSizePx),
      add: (provider: string, user?: number) => native().addWidget(provider, user ?? null),
      remove: (id: number) => native().removeWidget(id),
      reconfigure: (id: number) => native().reconfigureWidget(id),
      info: (id: number) => native().widgetInfo(id),
      ids: () => native().widgetIds(),
      takeRestoredIds: () => native().takeRestoredWidgetIds(),
    },
    notifications: {
      counts: () => native().notificationCounts(),
      hasAccess: () => native().hasNotificationAccess(),
      openAccess: () => native().openNotificationAccess(),
      /** Hatch's App info, where "Allow restricted settings" is (Android 13+, sideloaded). */
      openHatchAppInfo: () => native().openHatchAppInfo(),
    },
    media: {
      current: () => native().media(),
      open: () => native().openMedia(),
      playPause: () => native().mediaPlayPause(),
    },
    wallpaper: {
      colors: () => native().wallpaperColors(),
      setOffsets: (x: number, xStep: number) => offset.move(x, xStep),
      openPicker: () => native().openWallpaperPicker(),
    },
    system: {
      isDefaultHome: () => native().isDefaultHome(),
      openHomePicker: () => native().openHomePicker(),
      expandNotifications: () => native().expandNotifications(),
      expandQuickSettings: () => native().expandQuickSettings(),
      lockScreen: () => native().lockScreen(),
      hasAccessibility: () => native().hasAccessibility(),
      openAccessibilitySettings: () => native().openAccessibilitySettings(),
      openSettings: (action?: string) => native().openSettings(action ?? null),
      nextAlarm: () => native().nextAlarm(),
      battery: () => native().battery(),
      hasUsageAccess: () => native().hasUsageAccess(),
      openUsageAccess: () => native().openUsageAccess(),
      recentUsage: (days = 7) => native().recentUsage(days),
      profiles: () => native().profiles(),
      setProfilePaused: (user: number, paused: boolean) => native().setProfilePaused(user, paused),
      restartHome: () => native().restartHome(),
      /** "What Hatch may do": Hatch's own compiled screen (SPEC 5). False when it could not open. */
      showSetup: () => openSetup(),
    },
    iconPacks: {
      list: () => native().iconPacks(),
      icons: (pack: string) => native().iconPackIcons(pack),
      drawable: (pack: string, name: string, sizePx: number) => native().iconPackDrawable(pack, name, Math.round(sizePx)),
    },
    /** home/layout.json (and other files of the home app), read and written as text. */
    layout: {
      read: async <T = unknown>(): Promise<T | null> => {
        const text = await native().readHomeFile('layout.json');
        if (!text) return null;
        try {
          return JSON.parse(text) as T;
        } catch {
          return null;
        }
      },
      write: (value: unknown) => native().writeHomeFile('layout.json', JSON.stringify(value, null, 2) + '\n'),
      /** Plain text of any file of the home app (e.g. NOTES.md). */
      readFile: (name: string) => native().readHomeFile(name),
    },
    /** Items apps asked to pin ("Add to home screen?"), not yet placed. */
    takePinRequests: () => native().takePinRequests(),
    search: {
      /**
       * Called when the person submits from the Hatch bar on home. Return
       * true when handled, so nothing is sent to the regular Claude turn.
       */
      onSubmit: (fn: (text: string, input: 'text' | 'voice') => boolean) =>
        setSubmitInterceptor((text, appId, input) => appId === null && fn(text, input)),
    },
    /** Subscribe to a launcher event. Returns an unsubscribe function. */
    on: (event: LauncherEvent, fn: (payload: any) => void): (() => void) => {
      if (event === 'miniAppsChanged') watchMiniApps();
      if (event in BUS) return onBus(BUS[event as keyof typeof BUS], fn);
      if (!HatchLauncher) return () => {};
      const sub = HatchLauncher.addListener(EVENTS[event as keyof typeof EVENTS] as any, fn as any);
      return () => sub.remove();
    },
  };
}

export type Launcher = ReturnType<typeof createLauncher>;
