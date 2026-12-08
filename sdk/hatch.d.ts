// Types for the `hatch` API (SPEC 7). Must match app/src/runtime/hatch.ts:
// `bun run check` compares the module names, and the default apps are
// typechecked against this file.
//   import hatch from 'hatch';

declare module 'hatch' {
  import type * as Y from 'yjs';

  export type AppMessage = { from: string; channel: string; data: unknown };

  export type HatchApp = {
    /** This app's id (its folder name). */
    readonly id: string;
    /** Reload this app from its latest version. */
    reload(): void;
    /** Close this app. */
    close(): void;
    /** Write to this app's log (../../logs/<id>.log). */
    log(...args: unknown[]): void;
    /** Open another of the person's apps by id. */
    openApp(id: string): void;
    /** Send a message to the other open apps. */
    broadcast(channel: string, data: unknown): void;
    /** Messages from other open apps. Returns an unsubscribe function. */
    onMessage(fn: (m: AppMessage) => void): () => void;
    /** Not available yet: throws. */
    ask(prompt: string): never;
  };

  export type HatchDevice = {
    info(): {
      manufacturer: string | null;
      model: string | null;
      osVersion: string | null;
      sdk: number;
      hatchVersion: string | null;
      hatchBuild: string | null;
    };
    /** Shows a notification. Resolves false if the person said no to notifications. */
    notify(n: { title: string; body?: string; id?: string }): Promise<boolean>;
    keepAwake(on: boolean): Promise<void>;
    openUrl(url: string): Promise<void>;
    share(text: string): Promise<unknown>;
    startIntent(spec: { action?: string; data?: string; package?: string; extras?: Record<string, string | number | boolean> }): void;
    /** Opens an installed Android app. Resolves false if it is not installed. */
    launchApp(packageName: string): boolean;
  };

  /** Per-app key/value on this phone (same data as the kit's useStore). */
  export type HatchStore = {
    get<T = unknown>(key: string): T | undefined;
    set(key: string, value: unknown): void;
    delete(key: string): void;
    all(): Record<string, unknown>;
  };

  // ---- hatch.data: the person's data, shared across apps (SPEC 6.7) ----

  /** A stored record: your fields plus id, at (when it happened, ms) and app (which app wrote it). */
  export type DataRecord<T> = T & { id: string; at: number; app: string };
  export type DataQuery<T> = {
    /** Only records at or after this time (ms or Date). */
    since?: number | Date;
    /** Only records before this time. */
    until?: number | Date;
    /** Only records whose fields equal these values. */
    where?: Partial<T>;
    /** At most this many (after sorting). */
    limit?: number;
    /** Newest first (default: oldest first). */
    newestFirst?: boolean;
  };
  export type Collection<T> = {
    readonly name: string;
    /** Adds a record. `at` defaults to now. */
    add(value: T, opts?: { at?: number | Date }): Promise<DataRecord<T>>;
    /** Changes fields of a record (and its time with `at`). Resolves false if it is gone. */
    update(id: string, patch: Partial<T> & { at?: number | Date }): Promise<boolean>;
    /** Deletes a record. Resolves false if it was not there. */
    remove(id: string): Promise<boolean>;
    get(id: string): Promise<DataRecord<T> | null>;
    query(q?: DataQuery<T>): Promise<DataRecord<T>[]>;
    count(q?: DataQuery<T>): Promise<number>;
    /** Called after every change, from any app. Returns an unsubscribe function. */
    subscribe(fn: () => void): () => void;
  };
  export type HatchData = {
    /**
     * A collection by name: lowercase words joined by dots, "<topic>.<thing>"
     * ("water.glasses"). The first app to write one owns it. Using another
     * app's collection asks the person once; calls reject if they say no.
     */
    collection<T = Record<string, unknown>>(name: string): Collection<T>;
    /** Every collection on the phone and the app that owns it. */
    list(): Promise<{ name: string; owner: string | null }[]>;
    /** Start of today (local time), in ms. */
    today(): number;
    /** Start of the day `n` days ago (local time), in ms. daysAgo(0) = today(). */
    daysAgo(n: number): number;
  };

  // ---- actions: the Hatch bar runs these without opening the app (SPEC 6.8) ----

  /** What an action returns: the line the bar shows ("6 glasses today"), and optionally how to undo it. */
  export type ActionResult = string | { text: string; undo?: () => void | Promise<void> };
  /**
   * `export const actions: Actions = { addGlass: async ({ count = 1 }) => ... }`
   * from index.tsx. Each key must match an `actions[].id` in app.json.
   */
  export type Actions = Record<string, (params: Record<string, any>, context: ActionContext) => ActionResult | Promise<ActionResult>>;
  /** Who runs an action: the bar, a rule (with the rule's key and its event's values), or another app. */
  export type ActionContext = { via: 'bar' | 'rule' | 'app'; rule?: string; event?: Record<string, string> };

  // ---- hatch.automations: rules, Tasker for every app (SPEC 6.9) ----

  /**
   * A rule: when an event happens (`when`), and every state in `if` holds, do the
   * steps in `do` (1 to 8), in Android, with no screen. The same shape as in rules.json.
   * Triggers: time {at "HH:MM", days?}, once {at "YYYY-MM-DDTHH:MM"}, interval {minutes >= 15},
   * sun {event "sunrise"|"sunset", offset?}, place {place, on "arrive"|"leave"},
   * wifi {on "connect"|"disconnect", ssid?}, bluetooth {on, device?}, charging {on: boolean},
   * battery {below}, screen {on "on"|"off"|"unlock"}, headphones {on "connect"|"disconnect"},
   * appOpened {package | app}, notification {package, contains?, match?, number? {op, value}, every?},
   * calendar {on "start"|"end", before?, contains?}, data {collection}, event {name, app?}, manual.
   * States: time {from, to}, day {days}, place {place, at}, wifi {ssid?, on}, bluetooth {device?, on},
   * charging {on}, battery {op, value}, screen {on}, dnd {on}, headphones {on},
   * data {collection, since, where?, measure "count"|"sum:<field>", op, value}.
   * Steps: action {action, app?, params?}, notify {body, title?, buttons?, open?}, write {collection, fields},
   * open {app | package}, speak {text, volume?}, play {query | uri, package?, volume?},
   * dnd {mode}, ringer {mode}, volume {stream, percent}, torch {on}, timer {minutes, label?},
   * alarm {at, label?, days?}, emit {name, data?}, claude {prompt, app?}.
   * Text may use {result} {title} {text} {n} {level} {ssid} {device} {place} {event}.
   */
  export type RuleTrigger = { type: string; [k: string]: unknown };
  export type RuleState = { type: string; [k: string]: unknown };
  export type RuleStep = { type: string; [k: string]: unknown };
  export type Rule = { id: string; name: string; when: RuleTrigger; if?: RuleState[]; do: RuleStep[]; on?: boolean; cooldown?: number };
  /** A rule as the engine has it: key "<app>/<id>" (rules.json) or "<app>/~<id>" (set from code). */
  export type RuleInfo = Rule & {
    key: string;
    app: string;
    appName: string;
    source: 'code' | 'runtime';
    on: boolean;
    /** Permissions it still needs; askPending asks for them. */
    missing: string[];
    /** Android settings it needs that the phone does not allow yet; openSettings shows each. */
    access: RuleNeed[];
    /** Next run (time-like triggers), ms. */
    next?: number;
    /** "every day at 21:00". */
    whenText: string;
  };
  /** One line of the run log. `skipped`: why it did not run ("state", "cooldown", "needs permission", "missed"). */
  export type RuleRun = {
    t: number;
    key: string;
    app: string;
    name?: string;
    why?: string;
    ok?: boolean;
    skipped?: string;
    state?: string;
    needs?: string[];
    switched?: 'on' | 'off';
    /**
     * What each step did. A play step is ok only when Hatch saw the music play;
     * route "opened" with ok false means the music app opened and `why` says what
     * is not known ("needs notification access", "cannot confirm", "not playing");
     * `label` is the music app's name.
     */
    steps?: { type: string; ok: boolean; error?: string; route?: string; why?: string; label?: string }[];
    error?: string;
    ms?: number;
  };
  export type PhoneState = { charging: boolean; battery: number | null; wifi: string | null; bluetooth: string[]; headphones: boolean; screen: boolean; dnd: boolean; places?: string[]; time: string };
  /** Android settings rules may need. Hatch never turns them on itself: openSettings shows the owner the switch. */
  export type RuleNeed = 'notifications' | 'notificationAccess' | 'usageAccess' | 'backgroundLocation' | 'location' | 'exactAlarm' | 'dndAccess' | 'calendar' | 'bluetooth';
  export type HatchAutomations = {
    /** Replaces this app's rules from code (rules.json ones stay). Throws with the problems if one is invalid. */
    set(rules: Rule[]): Promise<void>;
    /** This app's rules (rules.json and set). */
    list(): Promise<RuleInfo[]>;
    /** Every app's rules. Asks the owner once ("auto:manage"); apps from someone else never get it. */
    listAll(): Promise<RuleInfo[]>;
    /** Turns a rule on or off (this app's, or any with auto:manage). */
    setEnabled(key: string, on: boolean): Promise<void>;
    /** Runs a rule now; its `if` states still apply. */
    runNow(key: string): Promise<void>;
    /** The run log, newest last: one rule, this app's, or every app's (`all`, auto:manage). */
    runs(opts?: { key?: string; all?: boolean; limit?: number }): Promise<RuleRun[]>;
    /** Called after each run while this app is open. Returns an unsubscribe function. */
    onRun(fn: (run: RuleRun) => void): () => void;
    /** A live trigger while this app is open (events, not times: use a timer for those). Returns an unsubscribe function. */
    on(trigger: RuleTrigger, fn: (event: Record<string, string>) => void): () => void;
    /** An event other rules can start on ({type: "event", name, app}). */
    emit(name: string, data?: Record<string, string | number | boolean>): void;
    /** What is true now. */
    state(): Promise<PhoneState>;
    /** Saved place names, for place triggers and states. */
    places(): Promise<string[]>;
    /** Saved places with where they are (auto:manage). */
    placesFull(): Promise<{ name: string; lat: number; lon: number; radius: number }[]>;
    /** Saves a place (auto:manage). Radius in meters, 100 to 2000 (default 150). */
    savePlace(name: string, where: { lat: number; lon: number; radius?: number }): Promise<void>;
    removePlace(name: string): Promise<void>;
    /** Asks now for what this app's rules (or one rule) need. Resolves what is still missing. */
    askPending(key?: string): Promise<string[]>;
    /** Android settings the rules on the phone need and Hatch does not have yet. */
    needs(): RuleNeed[];
    /** True when the phone allows one of those settings now. */
    has(need: RuleNeed): boolean;
    /** Shows the owner the Android switch or prompt for one need. */
    openSettings(need: RuleNeed): boolean;
    /** "every day at 21:00" for a trigger. */
    describe(trigger: RuleTrigger): string;
  };

  // ---- hatch.apps: the person's other apps, without opening them (owner 2026-12-07) ----

  export type AppActionResult =
    | { ok: true; text: string; undo: (() => Promise<void>) | null }
    | { ok: false; error: 'received' | 'missing' | 'timeout' | 'failed' | 'notAllowed'; detail?: string };
  export type HatchApps = {
    /**
     * Runs one of another app's actions (its `export const actions`) without
     * opening it, as the Hatch bar's "add a glass" does: a home screen button
     * that logs a puff. Resolves with the line the action returned and its undo.
     * Apps from someone else are refused, and cannot call this.
     */
    action(appId: string, action: string, params?: Record<string, unknown>): Promise<AppActionResult>;
  };

  export type HatchShared = {
    /** The app's own Y.Doc (the one useShared, useSharedList and useSharedText use). */
    doc(): Y.Doc;
  };

  // ---- hatch.net (bytes are Uint8Array; a string is sent as UTF-8) ----

  /** An open socket, listener, or mDNS registration or discovery. */
  export type NetHandle = number;

  export type NetEventMap = {
    /** A new connection on a tcpListen handle. `connection` is its own handle. */
    'net:accept': { handle: NetHandle; connection: NetHandle; remoteHost: string | null; remotePort: number };
    /** Bytes on a TCP connection, or a UDP packet (with the sender's host and port). */
    'net:data': { handle: NetHandle; data: Uint8Array; host?: string; port?: number };
    /** A handle closed (by either side). `error` is set if it broke. */
    'net:close': { handle: NetHandle; error?: string };
    'net:mdnsFound': { handle: NetHandle; name: string; type: string; host: string | null; port: number; txt: Record<string, string> };
    'net:mdnsLost': { handle: NetHandle; name: string; type: string };
  };
  export type NetEventName = keyof NetEventMap;

  export type HttpRequest = {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: Uint8Array | string;
    timeoutMs?: number;
  };
  export type HttpResponse = {
    status: number;
    /** status is 200 to 299 */
    ok: boolean;
    /** The final URL, after redirects. */
    url: string;
    /** Header names are lower-case. */
    headers: Record<string, string>;
    body: Uint8Array;
    text(): string;
    json<T = unknown>(): T;
  };
  export type LocalAddress = { interface: string; address: string; family: 'ipv4' | 'ipv6'; internal: boolean };

  export type HatchNet = {
    /** Opens a TCP connection. Data arrives as `net:data`; the end as `net:close`. Call on() first. */
    tcpConnect(host: string, port: number, opts?: { timeoutMs?: number }): Promise<NetHandle>;
    /** Listens on a TCP port (0 picks a free one). Each new connection arrives as `net:accept`. */
    tcpListen(port: number): Promise<{ handle: NetHandle; port: number }>;
    /** Binds a UDP port (0 picks a free one), optionally joining a multicast group on Wi-Fi. Packets arrive as `net:data`. */
    udpBind(port: number, opts?: { multicastGroup?: string }): Promise<{ handle: NetHandle; port: number }>;
    /** Sends bytes. UDP handles need {host, port} (a multicast group address works too). */
    send(h: NetHandle, data: Uint8Array | string, to?: { host?: string; port?: number }): Promise<void>;
    /** Closes a socket, listener, or mDNS registration or discovery. */
    close(h: NetHandle): Promise<void>;
    /** An HTTP request with no CORS limits. */
    http(req: HttpRequest): Promise<HttpResponse>;
    mdns: {
      /** Announces a service, e.g. register('Kitchen', '_hatch._tcp', 7000). The name may change if taken. */
      register(name: string, type: string, port: number): Promise<{ handle: NetHandle; name: string }>;
      /** Looks for a service type. Results arrive as `net:mdnsFound` / `net:mdnsLost`. Stop with close(handle). */
      discover(type: string): Promise<NetHandle>;
    };
    /** This phone's IP addresses on every network that is up. */
    localAddresses(): Promise<LocalAddress[]>;
    /** Listens for a net event. Only events for this app's own handles arrive. Returns an unsubscribe function. */
    on<E extends NetEventName>(event: E, fn: (e: NetEventMap[E]) => void): () => void;
    /** Decodes UTF-8 bytes to a string. */
    text(bytes: Uint8Array): string;
    /** Encodes a string as UTF-8 bytes. */
    bytes(text: string): Uint8Array;
  };

  // ---- hatch.ble (UUIDs: full 128-bit or the 16-bit short form like '180d') ----

  /** A connected device. It is the device id. */
  export type BleHandle = string;
  export type BleState = 'Unknown' | 'Resetting' | 'Unsupported' | 'Unauthorized' | 'PoweredOff' | 'PoweredOn';
  export type BleDevice = {
    id: string;
    name: string | null;
    rssi: number | null;
    /** Full lower-case UUIDs. */
    serviceUuids: string[];
    manufacturerData: Uint8Array | null;
  };
  export type BleCharacteristicInfo = {
    uuid: string;
    readable: boolean;
    writableWithResponse: boolean;
    writableWithoutResponse: boolean;
    notifiable: boolean;
    indicatable: boolean;
  };
  export type BleServiceInfo = { uuid: string; characteristics: BleCharacteristicInfo[] };
  export type GattCharacteristicDef = {
    uuid: string;
    properties: ('read' | 'write' | 'writeWithoutResponse' | 'notify' | 'indicate')[];
    /** The value reads return until setValue or notify changes it. */
    value?: Uint8Array;
  };
  export type GattServiceDef = { uuid: string; characteristics: GattCharacteristicDef[] };

  export type BleEventMap = {
    /** A device seen while scanning. */
    'ble:device': BleDevice;
    'ble:scanError': { message: string };
    /** A value from subscribe(). */
    'ble:notify': { handle: BleHandle; service: string; characteristic: string; value: Uint8Array };
    /** A connected device went away. */
    'ble:disconnect': { handle: BleHandle; error?: string };
    /** Another device read from this phone's GATT server (already answered with the current value). */
    'ble:serverRead': { deviceId: string; service: string; characteristic: string };
    /** Another device wrote to this phone's GATT server. */
    'ble:serverWrite': { deviceId: string; service: string; characteristic: string; value: Uint8Array };
    'ble:serverSubscribe': { deviceId: string; service: string; characteristic: string; subscribed: boolean };
    'ble:serverConnection': { deviceId: string; connected: boolean };
  };
  export type BleEventName = keyof BleEventMap;

  /** Errors carry a `code`: ERR_BLE_OFF, ERR_BLE_PERMISSION, ERR_BLE_UNSUPPORTED, ERR_BLE_NOT_CONNECTED, ... */
  export type HatchBle = {
    /** Bluetooth's state: 'PoweredOn' means ready. */
    state(): Promise<BleState>;
    /** Looks for nearby devices (asks for permission the first time). Each sighting arrives as `ble:device`. */
    scan(opts?: { services?: string[]; durationMs?: number; allowDuplicates?: boolean }): Promise<void>;
    stopScan(): Promise<void>;
    /** Connects and discovers services. Returns a handle (the device id). */
    connect(id: string, opts?: { timeoutMs?: number }): Promise<BleHandle>;
    disconnect(h: BleHandle): Promise<void>;
    services(h: BleHandle): Promise<BleServiceInfo[]>;
    read(h: BleHandle, service: string, characteristic: string): Promise<Uint8Array>;
    /** withResponse defaults to true. */
    write(h: BleHandle, service: string, characteristic: string, bytes: Uint8Array, opts?: { withResponse?: boolean }): Promise<void>;
    /** Turns on notifications. Values arrive as `ble:notify`. Resolves to an unsubscribe function. */
    subscribe(h: BleHandle, service: string, characteristic: string): Promise<() => void>;
    /**
     * Makes this phone visible to scanners. Android cannot advertise a custom
     * name; includeName adds the phone's own Bluetooth name. At most 31 bytes.
     */
    advertise(opts: {
      serviceUuids: string[];
      manufacturerData?: { companyId: number; data: Uint8Array };
      connectable?: boolean;
      includeName?: boolean;
    }): Promise<void>;
    stopAdvertise(): Promise<void>;
    /** This phone as a GATT server that other devices connect to. */
    gattServer: {
      /** Starts the server with these services, replacing any earlier ones. */
      start(services: GattServiceDef[]): Promise<void>;
      stop(): Promise<void>;
      /** Sets the value that reads return. */
      setValue(service: string, characteristic: string, value: Uint8Array): Promise<void>;
      /** Sets the value and notifies subscribed devices (or one). Resolves to how many were notified. */
      notify(service: string, characteristic: string, value: Uint8Array, opts?: { deviceId?: string }): Promise<number>;
    };
    /** Listens for a ble event. Returns an unsubscribe function. */
    on<E extends BleEventName>(event: E, fn: (e: BleEventMap[E]) => void): () => void;
  };


  // ---- launcher (SPEC 3.1): the home app uses these; any app may ----------

  /** dp, window coordinates (from measureInWindow): the icon an app grows out of. */
  export type Rect = { x: number; y: number; width: number; height: number };

  export type InstalledApp = {
    /** Stable key: "pkg/.Activity#userSerial". Use it in layout.json. */
    key: string;
    package: string;
    activity: string;
    label: string;
    /** User serial (work profile apps have their own). */
    user: number;
    work: boolean;
    /** Work profile paused. */
    paused: boolean;
    category: 'game' | 'audio' | 'video' | 'image' | 'social' | 'news' | 'maps' | 'productivity' | 'accessibility' | null;
    /** Paused by Digital Wellbeing or focus mode: draw it grey. */
    suspended: boolean;
    system: boolean;
    installed: number;
    /** Hatch's own app list and settings. */
    hatch: boolean;
  };

  export type IconOptions = {
    activity?: string;
    user?: number;
    /** dp, default 56. */
    size?: number;
    /** "system" (default), "circle", "squircle", "rounded", "square", "teardrop", or "corners:tl,tr,br,bl" (percent). */
    shape?: string;
    /** Themed icons: pass the kit colours primaryContainer and onPrimaryContainer. */
    themed?: { background: string; foreground: string } | null;
    /** Icon pack package name (from iconPacks.list()). */
    pack?: string | null;
    wrapLegacy?: boolean;
  };

  export type Shortcut = {
    id: string;
    package: string;
    shortLabel: string | null;
    longLabel: string | null;
    pinned: boolean;
    user: number;
    icon: string | null;
  };

  export type WidgetProvider = {
    provider: string;
    package: string;
    label: string;
    appLabel: string;
    user: number;
    minWidth: number;
    minHeight: number;
    minResizeWidth: number;
    minResizeHeight: number;
    maxResizeWidth: number;
    maxResizeHeight: number;
    targetCellWidth: number;
    targetCellHeight: number;
    resizeHorizontal: boolean;
    resizeVertical: boolean;
    configurable: boolean;
    reconfigurable: boolean;
    hasPreviewLayout: boolean;
    description: string | null;
  };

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
    /** Changes whenever the generated icon would (app.json, icon.svg, home/ui.json icons). */
    iconStamp: string | null;
  };

  export type WallpaperColors = {
    primary: string | null;
    secondary: string | null;
    tertiary: string | null;
    supportsDarkText: boolean;
    supportsDarkTheme: boolean;
    dark: boolean;
    palette: Record<string, string> | null;
  };

  export type Media = { package: string; title: string | null; artist: string | null; playing: boolean } | null;
  export type Battery = { level: number | null; charging: boolean; full: boolean };

  export type PinRequest =
    | { type: 'shortcut'; package: string; shortcutId: string; label: string; user: number }
    | { type: 'widget'; widgetId: number; info: WidgetProvider };

  /**
   * Events:
   * - appsChanged {reason, packages, user}: install, uninstall, update, suspend.
   * - shortcutsChanged {package, user}
   * - notificationCounts {counts}: keys are "pkg" (or "pkg@user" for work apps).
   * - media {media}: now playing.
   * - colorsChanged: new wallpaper colours or light/dark.
   * - homePressed {alreadyOnHome}: go to page 1, close the drawer and folders.
   * - homeBack: close the topmost thing. Home never leaves.
   * - homeShown: home came back to the front.
   * - pinRequest: call takePinRequests() and place the items.
   * - alarm {nextAlarm}, battery {level, charging, full}
   * - widgetsRestored: call widgets.takeRestoredIds() and remap layout.json.
   * - layoutChanged: layout.json may have changed on disk (read it again).
   * - miniAppsChanged: a mini-app was made, changed or deleted.
   * - query (string): what the person is typing in the Hatch bar ('' when done).
   */
  export type LauncherEvent =
    | 'appsChanged' | 'shortcutsChanged' | 'notificationCounts' | 'media' | 'colorsChanged'
    | 'homePressed' | 'homeShown' | 'homeBack' | 'pinRequest' | 'alarm' | 'battery' | 'widgetsRestored'
    | 'layoutChanged' | 'miniAppsChanged' | 'query';

  export type HatchLauncher = {
    apps: {
      list(): Promise<InstalledApp[]>;
      /** A cached PNG file URI, or null if the app is gone. */
      icon(pkg: string, opts?: IconOptions): Promise<string | null>;
      /** Opens the app, growing it out of `rect`. */
      launch(pkg: string, opts?: { activity?: string; user?: number; rect?: Rect | null }): boolean;
      /** Long-press shortcuts. Empty unless Hatch is the default home app. */
      shortcuts(pkg: string, opts?: { user?: number; size?: number; shape?: string }): Promise<Shortcut[]>;
      launchShortcut(pkg: string, id: string, opts?: { user?: number; rect?: Rect | null }): boolean;
      /** Keep a shortcut pinned while it is on the home screen. */
      pinShortcut(pkg: string, id: string, pinned: boolean, user?: number): boolean;
      /** Opens the system App info screen. */
      info(pkg: string, opts?: { activity?: string; user?: number; rect?: Rect | null }): boolean;
      /** Opens the system uninstall prompt. */
      uninstall(pkg: string, user?: number): boolean;
    };
    miniApps: {
      list(): Promise<MiniApp[]>;
      /** The same icon Recents shows, as a file URI. `sizePx` in pixels. */
      icon(id: string, sizePx: number): string | null;
      open(id: string, opts?: { name?: string; color?: string; rect?: Rect | null }): boolean;
      delete(id: string): Promise<boolean>;
      history(id: string): Promise<{ commit: string; time: number; message: string }[]>;
      restore(id: string, commit: string): void;
      /** Opens the app so its Hatch bar can change it. */
      changeIt(id: string): void;
      /** Opens the Hatch bar's sheet on the app's History (home screen only). */
      showHistory(id: string, name?: string): void;
      /** "Improve my apps overnight" (default on). Resolves the current value. */
      improveOvernight(): Promise<boolean>;
      setImproveOvernight(on: boolean): Promise<boolean>;
      /**
       * Every app's automations, short (the Automations app and hatch.automations have
       * more). `id` is the rule's key, `when` a plain line like "every day at 21:00". Home screen only.
       */
      automations(): Promise<{ id: string; name: string; on: boolean; when: string; trigger: string; app: string }[]>;
      /** Settings' switch for one automation. Resolves the new list. */
      setAutomationOn(id: string, on: boolean): Promise<{ id: string; name: string; on: boolean; when: string; trigger: string; app: string }[]>;
      /** Shows what the app may use (health, calendar, ...); untick to take back. Home screen only. */
      permissions(id: string): Promise<boolean>;
    };
    /** Starts making a new app from the home screen ("Make: <text>"). */
    make(text: string): string;
    /** Sends a question or automation request from the home screen ("Ask: <text>"); hatchd decides where it goes. */
    ask(text: string): string;
    /** The Hatch engine, for Settings: which engine runs, and the open source parts it ships. */
    engine: {
      info(): { engine: 'v2' | 'termux'; phase: 'idle' | 'downloading' | 'preparing' | 'starting' | 'ready' | 'failed'; fellBack: boolean; claudeVersion: string | null };
      licences(): { notice: string; components: { name: string; version: string; licence: string; source: string; binary: string }[] };
    };
    widgets: {
      providers(): Promise<WidgetProvider[]>;
      /** Preview image URI (or the app icon). */
      preview(provider: string, user?: number, maxSizePx?: number): Promise<string | null>;
      /** Asks to bind and runs the widget's setup screen. Null if cancelled. */
      add(provider: string, user?: number): Promise<{ widgetId: number; info: WidgetProvider | null } | null>;
      /** Frees the widget id. Call when a widget leaves the home screen. */
      remove(id: number): Promise<void>;
      /** "Widget settings" (reconfigurable widgets). */
      reconfigure(id: number): boolean;
      info(id: number): WidgetProvider | null;
      ids(): number[];
      takeRestoredIds(): Record<string, number>;
    };
    notifications: {
      counts(): Record<string, number>;
      hasAccess(): boolean;
      openAccess(): boolean;
      /** Hatch's App info, where "Allow restricted settings" is. */
      openHatchAppInfo(): boolean;
    };
    media: { current(): Media; open(): boolean; playPause(): boolean };
    wallpaper: {
      colors(): WallpaperColors;
      /** Pans the wallpaper with the pages: x 0..1, xStep = 1 / (pages - 1). */
      setOffsets(x: number, xStep: number): Promise<boolean>;
      openPicker(): boolean;
    };
    system: {
      isDefaultHome(): boolean;
      openHomePicker(): boolean;
      /** Pulls down the notification shade. False if Android blocked it. */
      expandNotifications(): boolean;
      expandQuickSettings(): boolean;
      /** Double tap to sleep. False until Hatch's accessibility service is on. */
      lockScreen(): boolean;
      hasAccessibility(): boolean;
      openAccessibilitySettings(): boolean;
      openSettings(action?: string): boolean;
      nextAlarm(): number | null;
      battery(): Battery | null;
      hasUsageAccess(): boolean;
      openUsageAccess(): boolean;
      recentUsage(days?: number): Promise<{ package: string; lastUsed: number; totalMs: number }[]>;
      profiles(): { user: number; work: boolean; paused: boolean }[];
      setProfilePaused(user: number, paused: boolean): boolean;
      restartHome(): void;
      /** Opens Hatch's own tour again (talking, changing, rules, the rescue). False if it could not open. */
      showTour(): boolean;
    };
    iconPacks: {
      list(): Promise<{ package: string; label: string }[]>;
      icons(pack: string): Promise<string[]>;
      drawable(pack: string, name: string, sizePx: number): Promise<string | null>;
    };
    /** home/layout.json as JSON. */
    layout: { read<T = unknown>(): Promise<T | null>; write(value: unknown): Promise<boolean> };
    takePinRequests(): PinRequest[];
    search: {
      /** Enter in the Hatch bar on home. Return true if handled (nothing goes to Claude). */
      onSubmit(fn: (text: string) => boolean): () => void;
    };
    on(event: LauncherEvent, fn: (payload: any) => void): () => void;
  };

  export type NearbyEventMap = {
    /** A phone advertising the service you discover. */
    'nearby:found': { endpointId: string; name: string; serviceId: string };
    'nearby:lost': { endpointId: string };
    /** A connection is up (you connected, or a phone connected to you: incoming ones are accepted automatically). */
    'nearby:connected': { endpointId: string; name: string };
    'nearby:disconnected': { endpointId: string };
    /** Bytes from a connected phone; `text` is the same bytes read as UTF-8. */
    'nearby:payload': { endpointId: string; bytes: Uint8Array; text: string };
    /** Another app took over advertising or discovery (one of each at a time on a phone). */
    'nearby:stopped': { what: 'advertise' | 'discover' };
  };

  /**
   * Phone to phone with no internet (Nearby Connections, P2P_CLUSTER). Typical use:
   * both phones advertise and discover the same serviceId, and one connects.
   * Everything opened is closed when the app closes.
   */
  export type HatchNearby = {
    /** Largest Uint8Array send() takes; split bigger data. */
    readonly maxBytes: number;
    /** Be findable. `name` defaults to the phone's name. */
    advertise(serviceId: string, name?: string): Promise<void>;
    /** Look for phones advertising serviceId: "nearby:found" / "nearby:lost". */
    discover(serviceId: string): Promise<void>;
    stopAdvertising(): Promise<void>;
    stopDiscovery(): Promise<void>;
    /** Connect to a found phone. Resolves when connected. */
    connect(endpointId: string, name?: string): Promise<void>;
    /** Send bytes, or a string as UTF-8. Arrives as "nearby:payload". */
    send(endpointId: string, data: Uint8Array | string): Promise<void>;
    disconnect(endpointId: string): Promise<void>;
    stopAll(): Promise<void>;
    /** Returns an unsubscribe function. */
    on<E extends keyof NearbyEventMap>(event: E, fn: (e: NearbyEventMap[E]) => void): () => void;
  };

  /** Sending apps to other people (used by the home screen). */
  export type HatchShare = {
    /**
     * Shares one of your apps as a link through the share sheet (plain text, any chat app).
     * Hatch on the other phone fetches the app from this phone over P2P while Hatch runs here,
     * and keeps getting your changes. Resolves "shared" once the share sheet opened.
     */
    shareLink(appId: string): Promise<'shared' | 'failed'>;
    /** Shares one of your apps as a .hatch file through the share sheet. */
    shareFile(appId: string): Promise<void>;
    /** The app's active share link: [{ at }] (when it was made) while it is shared, else []. */
    links(appId: string): { at: number }[];
    /**
     * "Shared links": when the link was made, with Stop sharing. Stopping means
     * nobody new can add the app; people who have it keep their copy without updates.
     */
    manageLinks(appId: string): Promise<'stopped' | 'kept' | 'none'>;
  };

  // ---- personal data (health, calendar, contacts, photos, notifications) ----
  // Each one is a grant the person allows per app: Hatch asks on first use
  // ("Allow once", "Always", "No"). "No" rejects with code ERR_HATCH_NOT_ALLOWED.
  // Times are epoch milliseconds.

  export type TimeRange = {
    /** Start, as a Date or epoch milliseconds. */
    from: Date | number;
    /** End (default: now). */
    to?: Date | number;
  };

  // ---- health ----

  export type HealthStatus = 'available' | 'needsUpdate' | 'unavailable';
  export type StepsBucket = { start: number; end: number; count: number };
  export type SleepStage = 'awake' | 'outOfBed' | 'light' | 'deep' | 'rem' | 'asleep' | 'unknown';
  export type SleepSession = {
    start: number;
    end: number;
    title: string | null;
    stages: { start: number; end: number; stage: SleepStage }[];
    /** Package of the app that recorded it (Samsung Health, a watch app, ...). */
    source: string;
  };
  export type HeartRateSample = { time: number; bpm: number };
  export type WorkoutType =
    | 'running' | 'walking' | 'hiking' | 'cycling' | 'swimming' | 'strength' | 'yoga' | 'pilates'
    | 'hiit' | 'elliptical' | 'rowing' | 'stairs' | 'dancing' | 'tennis' | 'other';
  export type Workout = { start: number; end: number; type: WorkoutType; title: string | null; source: string };

  export type HatchHealth = {
    /** Whether Health Connect is on this phone. "needsUpdate": it must be installed or updated first. */
    status(): HealthStatus;
    /** True if this app may read the health data it uses already (no prompt). */
    isAllowed(): Promise<boolean>;
    /** Opens Health Connect, where the person connects Samsung Health or a watch. */
    openSettings(): boolean;
    /** Step totals per local day (default), per hour, or one total. */
    steps(range: TimeRange & { by?: 'day' | 'hour' | 'total' }): Promise<StepsBucket[]>;
    /** Steps since local midnight. 0 also when nothing on the phone records steps: see hasStepData. */
    stepsToday(): Promise<number>;
    /**
     * False when no app on this phone has written any steps to Health Connect in
     * the last 30 days (no step source: connect Samsung Health or a watch), so
     * an app can say so instead of showing 0.
     */
    hasStepData(): Promise<boolean>;
    /** Sleep sessions overlapping the range, with stages when the tracker records them. */
    sleep(range: TimeRange): Promise<SleepSession[]>;
    /** Heart rate samples, oldest first. */
    heartRate(range: TimeRange): Promise<HeartRateSample[]>;
    /** Workouts overlapping the range. */
    exercise(range: TimeRange): Promise<Workout[]>;
  };

  // ---- calendar ----

  export type Calendar = {
    id: string;
    name: string;
    account: string;
    color: string | null;
    /** New events can go here. */
    writable: boolean;
    primary: boolean;
    visible: boolean;
  };
  export type CalendarEvent = {
    /** The event's id. A repeating event shows once per occurrence, with the same id. */
    id: string;
    start: number;
    end: number;
    title: string;
    /** All-day events start and end at local midnight. */
    allDay: boolean;
    location: string | null;
    notes: string | null;
    calendarId: string;
    calendar: string;
    repeats: boolean;
  };
  export type NewCalendarEvent = {
    title: string;
    start: Date | number;
    /** Default: an hour after start (the next day for all-day events). */
    end?: Date | number;
    allDay?: boolean;
    location?: string;
    notes?: string;
    /** Default: the phone's main calendar. */
    calendarId?: string;
  };

  export type HatchCalendar = {
    calendars(): Promise<Calendar[]>;
    /**
     * Event occurrences in the range, by start time. The same event in two
     * calendars (a Google account and the phone's own copy) shows once.
     */
    events(range: TimeRange & { calendarIds?: string[] }): Promise<CalendarEvent[]>;
    /** Adds an event (asks for "add events" first). Resolves with its id. */
    addEvent(event: NewCalendarEvent): Promise<string>;
    /** Changes an event this app added. */
    updateEvent(id: string, patch: Partial<NewCalendarEvent>): Promise<void>;
    /** Deletes an event this app added. */
    deleteEvent(id: string): Promise<void>;
  };

  // ---- contacts ----

  export type Contact = {
    id: string;
    name: string;
    starred: boolean;
    phones: { number: string; label: string }[];
    emails: { address: string; label: string }[];
    /** "1990-04-12", or "--04-12" when the year is not known. */
    birthday: string | null;
  };

  export type HatchContacts = {
    /** Contacts sorted by name; `query` matches names. Default limit 500. */
    list(opts?: { query?: string; limit?: number }): Promise<Contact[]>;
    get(id: string): Promise<Contact | null>;
  };

  // ---- photos ----

  export type Photo = {
    /** content:// URI: pass it to <Image source={{ uri }} /> or expo-image. */
    uri: string;
    name: string | null;
    mimeType: string | null;
    width: number;
    height: number;
    /** Bytes. */
    size: number | null;
    /** When it was taken (from the photo), if known. */
    takenAt: number | null;
  };

  export type HatchPhotos = {
    /** Opens the phone's photo picker. Resolves with the photos picked ([] if none). */
    pick(opts?: { max?: number }): Promise<Photo[]>;
    /** The bytes of a photo this app picked (up to 20 MB). */
    read(uri: string): Promise<Uint8Array>;
    /** Stops keeping access to a picked photo. */
    forget(uri: string): Promise<void>;
  };

  // ---- notifications ----

  export type PhoneNotification = {
    key: string;
    /** The app that posted it, e.g. "com.whatsapp". */
    package: string;
    /** That app's name. */
    app: string;
    title: string | null;
    text: string | null;
    postedAt: number;
    category: string | null;
    ongoing: boolean;
  };

  export type HatchNotifications = {
    /** True if Hatch has notification access (the same switch as the home screen's dots). */
    hasAccess(): boolean;
    /** True if this app may read notifications from `source` already (no prompt). */
    isAllowed(source: string): boolean;
    /** Notifications from `source` (a package name) showing now, newest first. */
    list(source: string): Promise<PhoneNotification[]>;
    /**
     * New notifications from `source` as they arrive. Asks on first use. Returns
     * an unsubscribe function; Hatch also stops it when the app closes.
     */
    on(
      source: string,
      fn: (n: PhoneNotification) => void,
      opts?: { onRemoved?: (key: string) => void; onError?: (e: Error) => void }
    ): () => void;
  };

  // ---- groups: share this app's data with friends (SPEC 6.10) ----
  // End-to-end encrypted, kept on every member's phone, synced with whoever is
  // online. No server. Writes made offline merge when phones meet.

  export type GroupMember = {
    /** Stable per phone. */
    id: string;
    name: string;
    /** This phone. */
    me: boolean;
    /** Connected right now (always true for you). */
    online: boolean;
    /** Made the group. Their app changes reach everyone. */
    creator: boolean;
  };

  export type GroupInfo = {
    id: string;
    name: string;
    appId: string | null;
    appName: string | null;
    /** This phone's member id. */
    me: string;
    /** The creator's member id. */
    creator: string | null;
    members: GroupMember[];
    /** How many members are online, you included. */
    online: number;
    /** Last time something arrived from another phone (ms), or null. */
    lastSync: number | null;
    /** You can write (false for a moment right after joining). */
    writable: boolean;
    /** You were removed or left: the data you had stays, nothing new arrives. */
    removed: boolean;
  };

  /** A record in a group collection: your fields plus id, at (ms), by (member id) and first (who added it). */
  export type GroupRecord<T> = T & { id: string; at: number; by: string; first: string };

  /** A file in a group: keep it in a record; anyone in the group can open it. */
  export type GroupFile = { core: string; blob: unknown; size: number; name: string; type: string };

  export type GroupCollection<T> = {
    readonly name: string;
    /** Adds a record with a new id. */
    add(value: T, opts?: { id?: string; at?: number | Date }): Promise<GroupRecord<T>>;
    /** Sets a record (replaces all its fields). */
    set(id: string, value: T, opts?: { at?: number | Date }): Promise<void>;
    /** Changes some fields. `null` deletes a field. Resolves false if the record is gone. */
    update(id: string, patch: Partial<{ [K in keyof T]: T[K] | null }>): Promise<boolean>;
    remove(id: string): Promise<boolean>;
    get(id: string): Promise<GroupRecord<T> | null>;
    /** All records, oldest first by `at`. */
    list(): Promise<GroupRecord<T>[]>;
    /** Called after every change to this collection, from any member. */
    subscribe(fn: () => void): () => void;
  };

  export type GroupInvite = {
    /** https://hatch.mempoolsurfer.com/j/... Send it any way you like. */
    link: string;
    /** The link as a QR code: an SVG path in a size x size box (draw with react-native-svg, or use <InviteQr />). */
    qr: { path: string; size: number };
    /** When the link stops working (ms). */
    expires: number;
  };

  export type Group = {
    readonly id: string;
    info(): Promise<GroupInfo>;
    collection<T = Record<string, unknown>>(name: string): GroupCollection<T>;
    members(): Promise<GroupMember[]>;
    /** Your member id in this group. */
    me(): Promise<string>;
    files: {
      /** Adds a file (up to 64 MB). Keep the reference in a record. */
      add(bytes: Uint8Array | { base64: string }, opts?: { name?: string; type?: string }): Promise<GroupFile>;
      /** A file:// URI for the file, downloaded from whoever has it if needed. Rejects ERR_GROUP_UNAVAILABLE if nobody who has it is online. */
      uri(file: GroupFile): Promise<string>;
    };
    /** A link (and QR code) that lets one or more people join for 7 days, or `days`. */
    invite(opts?: { days?: number }): Promise<GroupInvite>;
    rename(name: string): Promise<void>;
    /** Removes a member: the group moves to new keys they do not get. */
    remove(memberId: string): Promise<void>;
    /** Leaves the group. Your copy stays on your phone. */
    leave(): Promise<void>;
    /** Called on any change: records, members, who is online, sync. */
    subscribe(fn: (e: GroupEvent) => void): () => void;
  };

  export type GroupEvent =
    | { type: 'change'; group: string; collection: string }
    | { type: 'members' | 'status' | 'app'; group: string }
    | { type: 'joined'; group: string; name: string }
    | { type: 'moved'; group: string; to: string };

  export type HatchGroups = {
    /** False on a Hatch without groups (an old version). */
    readonly available: boolean;
    /** This app's groups on this phone. */
    list(): Promise<GroupInfo[]>;
    /** Makes a group for this app, with you in it. */
    create(name: string): Promise<Group>;
    open(id: string): Group;
    /** Called when this app's groups change (one added, joined, left, renamed). */
    subscribe(fn: () => void): () => void;
  };

  // ---- worker: this app's own background part (SPEC 6.10) ----
  // worker.js next to index.tsx runs in a separate process with real sockets
  // (TCP, UDP) and npm libraries. Apps from someone else ask for network first.

  export type WorkerEventMap = {
    message: unknown;
    bytes: { bytes: Uint8Array; meta: Record<string, unknown> };
    exit: { code: number; error: string | null };
  };

  export type HatchWorker = {
    /** Starts this app's worker (worker.js), or attaches to the running one. Apps from someone else ask for network access first. */
    start(): Promise<void>;
    /** Sends a JSON-able message to the worker (hatch.on('message') there). */
    send(message: unknown): void;
    /** Sends bytes (up to 16 MB) with optional JSON meta (hatch.on('bytes') there). */
    sendBytes(bytes: Uint8Array, meta?: Record<string, unknown>): void;
    on<K extends keyof WorkerEventMap>(event: K, fn: (e: WorkerEventMap[K]) => void): () => void;
    /** Stops it. It also stops when the app closes. */
    stop(): void;
  };

  /** Modules that arrive in later versions of Hatch. Calling them throws. */
  type NotYet = () => never;

  export type Hatch = {
    app: HatchApp;
    apps: HatchApps;
    device: HatchDevice;
    store: HatchStore;
    shared: HatchShared;
    data: HatchData;
    launcher: HatchLauncher;
    ble: HatchBle;
    nearby: HatchNearby;
    share: HatchShare;
    health: HatchHealth;
    calendar: HatchCalendar;
    contacts: HatchContacts;
    photos: HatchPhotos;
    notifications: HatchNotifications;
    wifiDirect: NotYet;
    net: HatchNet;
    group: HatchGroups;
    worker: HatchWorker;
    /** Rules: run things on events and conditions, in the background (SPEC 6.9). */
    automations: HatchAutomations;
    fs: NotYet;
    shell: NotYet;
  };

  const hatch: Hatch;
  export default hatch;
  export const app: HatchApp;
  export const apps: HatchApps;
  export const device: HatchDevice;
  export const store: HatchStore;
  export const shared: HatchShared;
  export const data: HatchData;
  export const launcher: HatchLauncher;
  export const net: HatchNet;
  export const ble: HatchBle;
  export const nearby: HatchNearby;
  export const share: HatchShare;
  export const health: HatchHealth;
  export const calendar: HatchCalendar;
  export const contacts: HatchContacts;
  export const photos: HatchPhotos;
  export const notifications: HatchNotifications;
  export const group: HatchGroups;
  export const worker: HatchWorker;
}
