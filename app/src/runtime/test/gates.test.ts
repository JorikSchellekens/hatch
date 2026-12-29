// What an app may not use (SPEC 13): the stand-in for a refused library, and the native
// lists that do the closing, read from the Kotlin so they cannot drift.
import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { deniedModule } from '../denied';
import { BLOCKED_FOR_RECEIVED, GATED_MODULES } from '../gates';

const repo = path.join(import.meta.dir, '../../../..');
const read = (p: string) => fs.readFileSync(path.join(repo, p), 'utf8');
const runtime = 'modules/hatch-runtime/android/src/main/java/dev/hatch/runtime';
const kotlin = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === 'build' || e.name === 'test' ? [] : e.isDirectory() ? kotlin(path.join(dir, e.name)) : e.name.endsWith('.kt') ? [path.join(dir, e.name)] : []));

/** esbuild's own interop helpers, as in every bundle. */
const toESM = (mod: any) => {
  const target = mod != null ? Object.create(Object.getPrototypeOf(mod)) : {};
  for (const key of Object.getOwnPropertyNames(mod)) if (!Object.hasOwn(target, key) && key !== 'default') Object.defineProperty(target, key, { get: () => mod[key], enumerable: true });
  return target;
};

describe('a refused library', () => {
  const code = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return (e as { code?: string }).code;
    }
    return 'allowed';
  };

  test('loads, its constants can be read, and using it is refused with a code', () => {
    for (const lib of [deniedModule('expo-file-system') as any, toESM(deniedModule('expo-file-system'))]) {
      expect(code(() => lib.Paths.document.uri)).toBe('allowed');
      expect(code(() => new lib.File(lib.Paths.document, 'a.json'))).toBe('ERR_HATCH_NOT_ALLOWED');
      expect(code(() => lib.readAsStringAsync('x'))).toBe('ERR_HATCH_NOT_ALLOWED');
      expect(code(() => lib.Accuracy.High())).toBe('ERR_HATCH_NOT_ALLOWED');
    }
    expect(() => (deniedModule('expo-camera') as any).CameraView({})).toThrow('Not allowed: expo-camera');
  });

  test('it is no promise and no React element, so awaiting or importing it does not trip', async () => {
    const lib = deniedModule('expo-camera') as any;
    expect(await lib).toBe(lib);
    expect(lib.CameraView.$$typeof).toBeUndefined();
    expect(lib.default).toBe(lib);
  });

  test('in a test run it is left out quietly', async () => {
    const lib = deniedModule('expo-location', true) as any;
    expect(lib.CameraView({})).toBeNull();
    expect(lib.useCameraPermissions()[0]).toBeNull();
    expect((await lib.useCameraPermissions()[1]()).granted).toBe(false);
    lib.addHeadingListener(() => {}).remove();
    await expect(lib.getCurrentPositionAsync({ accuracy: lib.Accuracy.High })).rejects.toThrow('Not used in a test run');
  });
});

describe('the native side', () => {
  const gates = read(`${runtime}/GatedModules.kt`);
  const grants = Object.fromEntries([...read(`${runtime}/Grants.kt`).matchAll(/const val (\w+) = "([^"]+)"/g)].map((m) => [m[1], m[2]]));

  test('every module of every gated library is left out under the same capability', () => {
    const native = Object.fromEntries([...gates.matchAll(/"(expo\.modules\.[\w.]+)" to Grants\.(\w+)/g)].map((m) => [m[1], grants[m[2]]]));
    const wanted: Record<string, string> = {};
    for (const [lib, capability] of Object.entries(GATED_MODULES)) {
      const { android } = JSON.parse(read(`node_modules/${lib}/expo-module.config.json`));
      for (const m of android.modules) wanted[typeof m === 'string' ? m : m.class] = capability;
    }
    expect(native).toEqual(wanted);
    expect(BLOCKED_FOR_RECEIVED).toEqual(['react-native-ble-plx']);
    expect(gates).toContain('"com.bleplx.BlePlxPackage" to Grants.BLE');
  });

  test('the host loads none of them before they are needed (an app from someone else has no native side to load)', () => {
    const files = [...fs.readdirSync(path.join(repo, 'app/src'), { recursive: true }), ...fs.readdirSync(path.join(repo, 'packages/kit/src'), { recursive: true }).map((f) => `../../packages/kit/src/${f}`)]
      .map(String)
      .filter((f) => /\.tsx?$/.test(f) && !/test\//i.test(f));
    const eager = files.filter((f) =>
      [...read(path.join('app/src', f)).matchAll(/^import (?!type)[^;]*?from '([^']+)'/gm)].some((m) => m[1] in GATED_MODULES)
    );
    expect(eager).toEqual([]);
  });

  test('every private file Hatch keeps in filesDir is on the closed list', () => {
    const closed = new Set([...(read(`${runtime}/PrivateFiles.kt`).match(/IN_FILES = setOf\(([^)]*)\)/)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    const used = kotlin(path.join(repo, 'modules')).flatMap((f) =>
      [...fs.readFileSync(f, 'utf8').matchAll(/File\((?:\w+\.)*(?:filesDir|files), "([^"/]+)/g)].map((m) => m[1])
    );
    expect(used).toContain('hatch');
    expect(used).toContain('engine');
    expect([...new Set(used)].filter((n) => !closed.has(n))).toEqual([]);
  });

  test('a backup never takes one of Hatch\'s private files for an app\'s, and a restore\'s folders are private', () => {
    const src = read(`${runtime}/PrivateFiles.kt`);
    const names = (s: string) => [...s.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]).sort();
    const closed = names(src.match(/IN_FILES = setOf\(([^)]*)\)/)?.[1] ?? '');
    expect(closed.length).toBeGreaterThan(3);
    expect(names(read('packages/bare/src/backup/sources.js').match(/HATCH_NAMES = \[([^\]]*)\]/)?.[1] ?? '')).toEqual(closed.filter((n) => n !== 'stores' && n !== 'SQLite'));
    const restore = read('packages/bare/src/backup/restore.js');
    for (const n of names(src.match(/RESTORE = setOf\(([^)]*)\)/)?.[1] ?? '')) expect(restore).toContain(`hatch: '${n}'`);
    expect(src).toContain('if (parts[0] in RESTORE) return true');
    // And the names AppStores and StoreMove look for while one is on its way.
    for (const n of ["'hatch/restore.json'", "priv: 'hatch/restoring'", "priv: 'hatch/before-restore'"]) expect(restore).toContain(n);
  });

  test('backup and restore are for Hatch only, and a restore is carried out before anything opens a file, and not in the start', () => {
    const src = read(`${runtime}/HatchBackupModule.kt`);
    const calls = [...src.matchAll(/^    (?:Async)?Function\("(\w+)"\)(.*(?:\n      .*)?)/gm)];
    expect(calls.length).toBeGreaterThan(8);
    expect(calls.filter((m) => !/hatchOnly\(\)|plain \{/.test(m[2])).map((m) => m[1])).toEqual([]);
    // Hatch's own start only looks: no process, no waiting, no end. The work is RestoreActivity's.
    const backup = read(`${runtime}/Backup.kt`);
    const start = backup.slice(backup.indexOf('fun mayOpen('), backup.indexOf('fun opened('));
    expect(start).toContain('RestoreStart.opens(');
    expect(start).not.toMatch(/exit\(|killProcess|endOthers|open\(context|job\(|runBlocking|carryOut|attempt\(|sleep\(/);
    expect(backup.match(/carryOut\(context/g)).toHaveLength(1);
    expect(read(`${runtime}/RestoreActivity.kt`)).toContain('Backup.carryOut(context)');
    expect(read(`${runtime}/HatchRuntimePackage.kt`)).toContain('if (!Backup.mayOpen(application)) return');
    const workers = kotlin(path.join(repo, 'modules')).map((f) => fs.readFileSync(f, 'utf8')).join('\n').split(/^class \w+\(context: Context, params: WorkerParameters\) : /m).slice(1);
    expect(workers.length).toBeGreaterThan(4);
    expect(workers.filter((w) => w.startsWith('CoroutineWorker') && !w.slice(0, 200).includes('if (!Backup.opened()) return Result.retry()'))).toEqual([]);
    for (const [f, next] of [[`${runtime}/HatchRuntimePackage.kt`, 'Foreground'], ['modules/hatch-engine/android/src/main/java/dev/hatch/engine/HatchEnginePackage.kt', 'Rules.init']]) {
      const s = read(f);
      const at = s.indexOf('Backup.mayOpen(application)');
      expect(at).toBeGreaterThan(0);
      expect(s.indexOf(next, s.indexOf('override fun onCreate(application'))).toBeGreaterThan(at);
    }
  });

  test("Expo's file check and every argument of a native call ask Hatch, and nothing is allowed before it has answered", () => {
    const core = 'node_modules/expo-modules-core/android/src/main/java/expo/modules/kotlin';
    const src = read(`${core}/services/FilePermissionService.kt`);
    expect(src).toContain('val guard = AppGuard.current ?: return EnumSet.noneOf(Permission::class.java)');
    expect(src).toContain('address != null && (current?.refusesAddress(context, address) ?: true)');
    expect(read(`${core}/types/AnyType.kt`)).toContain('AppGuard.check(value, converterContext)');
    expect(read(`${runtime}/AppStores.kt`)).toContain('AppGuard.current = this');
    expect(read(`${runtime}/HatchRuntimePackage.kt`)).toContain('AppStores.init(application)');
  });

  test('every library that opens an address on its own asks too', () => {
    const asks: Record<string, string[]> = {
      '@react-native-community/slider/android/src/main/java/com/reactnativecommunity/slider/ReactSlider.java': ['AppGuard.refuses(getContext(), uri)'],
      '@shopify/react-native-skia/android/src/main/java/com/reactnative/skia/PlatformContext.java': ['AppGuard.refuses('],
      '@shopify/react-native-skia/android/src/main/java/com/reactnative/skia/RNSkVideo.java': ['AppGuard.refuses('],
      'react-native-svg/android/src/main/java/com/horcrux/svg/ImageView.java': ['AppGuard.refuses('],
      'react-native-screens/android/src/main/java/com/swmansion/rnscreens/gamma/helpers/ImageLoader.kt': ['AppGuard.refuses('],
      'expo-gl/common/EXGLImageUtils.cpp': ['hatchRefuses('],
      'expo-sqlite/android/src/main/java/expo/modules/sqlite/SQLiteModule.kt': ['AppGuard.get().database(androidContext, parsedPath)'],
      'expo-sqlite/android/src/main/cpp/NativeDatabaseBinding.cpp': ['hatchGuard(', 'exsqlite3_set_authorizer(db, hatchAuthorize, nullptr)'],
      'expo-print/android/src/main/java/expo/modules/print/PrintPDFRenderTask.kt': ['AppGuard.get().closePage(webView)'],
      'expo-secure-store/android/src/main/java/expo/modules/securestore/SecureStoreModule.kt': ['AppGuard.get().secretPrefix('],
      'expo/android/src/main/java/expo/modules/fetch/ExpoFetchModule.kt': ['AppGuard.get().ownCookies('],
      'react-native-webview/android/src/main/java/com/reactnativecommunity/webview/RNCWebView.java': ['hatchRefuses(', 'webProfile('],
    };
    for (const [file, lines] of Object.entries(asks)) for (const line of lines) expect(read(`node_modules/${file}`)).toContain(line);
  });

  test("Expo's second web view, which nothing here uses, is not in the app", () => {
    expect(JSON.parse(read('app/package.json')).expo.autolinking.exclude).toContain('@expo/dom-webview');
  });

  test("the move of older secrets leaves Hatch's own where they are", () => {
    const kept = [...(read(`${runtime}/StoreMove.kt`).match(/val HATCH = listOf\(([^)]*)\)/)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const used = fs
      .readdirSync(path.join(repo, 'app/src'), { recursive: true })
      .map((f) => path.join('app/src', String(f)))
      .filter((f) => /\.tsx?$/.test(f) && !/test\//i.test(f) && /from 'expo-secure-store'/.test(read(f)))
      .flatMap((f) => [...read(f).matchAll(/'(hatch\.[\w.]+)'/g)].map((m) => m[1]));
    expect(used).toContain('hatch.onboarded.v1');
    expect(used.filter((k) => !kept.some((p) => k.startsWith(p)))).toEqual([]);
  });

  test('a file in the records is where the file rule expects it', () => {
    expect(read('packages/bare/src/engine.js')).toContain("path.join(this.dir, 'files', ref.scope.slice(0, 16), n)");
    expect(read(`${runtime}/GroupsEngine.kt`)).toContain('File(app.filesDir, "hatch/groups")');
    expect(read(`${runtime}/PrivateFiles.kt`)).toContain('$files/hatch/groups/files/');
  });

  test('a patched Expo library is built from its source: the ready-made one has no patch in it', () => {
    const { buildFromSource } = JSON.parse(read('app/package.json')).expo.autolinking.android;
    const patched = Object.keys(JSON.parse(read('package.json')).patchedDependencies).map((k) => k.replace(/@[^@]+$/, ''));
    for (const lib of patched) {
      const dir = path.join(repo, 'node_modules', lib, 'expo-module.config.json');
      if (fs.existsSync(dir) && fs.readFileSync(dir, 'utf8').includes('"publication"')) expect(buildFromSource).toContain(lib);
    }
    expect(patched).toContain('expo-sqlite');
  });

  test("the names of React Native's and Fresco's that ReactDoors reaches for by hand are there", () => {
    const rn = 'node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react';
    const net = read(`${rn}/modules/network/NetworkingModule.kt`);
    expect(net).toContain('internal fun addUriHandler(');
    expect(net).toContain('internal fun addRequestBodyHandler(');
    for (const f of ['modules/network/NetworkingModule.kt', 'modules/websocket/WebSocketModule.kt']) expect(read(`${rn}/${f}`)).toMatch(/\bcookieHandler\b/);
    expect(read(`${rn}/modules/network/ForwardingCookieHandler.kt`)).toMatch(/va[lr] cookieManager\b/);
    expect(read(`${rn}/shell/MainReactPackage.kt`)).toMatch(/ImageLoaderModule\.NAME|"ImageLoader"/);
    const doors = read(`${runtime}/ReactDoors.kt`);
    for (const f of ['Instances.kt', '../../../../../../../../hatch-launcher/android/src/main/java/dev/hatch/launcher/HomeHost.kt']) expect(read(`${runtime}/${f}`)).toContain('ReactDoors.on(packages(app))');
    expect(doors).toContain('"cookieHandler"');
    expect(read('app/app.config.js')).toContain("'./plugins/withReactDoors'");
  });

  test("the screen for a restore that is halfway starts nothing else in its process, or the build stops", () => {
    const { startNothing } = require('../../../plugins/withRestoreScreen');
    const out = startNothing('  override fun onCreate() {\n    super.onCreate()\n    loadReactNative(this)\n');
    expect(out.indexOf('RestoreActivity.here()) return')).toBeLessThan(out.indexOf('loadReactNative'));
    expect(startNothing(out)).toBe(out);
    expect(() => startNothing('something else')).toThrow('withRestoreScreen');
    expect(read('modules/hatch-runtime/android/src/main/AndroidManifest.xml')).toMatch(/RestoreActivity"\s+android:process=":restore"/);
  });

  test("the app's own React instance gets the wrapped package, or the build stops", () => {
    const { closeDoors } = require('../../../plugins/withReactDoors');
    const main = 'packageList =\n        PackageList(this).packages.apply {\n        }';
    const out = closeDoors(main);
    expect(out).toContain('dev.hatch.runtime.ReactDoors.on(PackageList(this).packages).apply {');
    expect(closeDoors(out)).toBe(out);
    expect(() => closeDoors('something else')).toThrow('withReactDoors');
  });
});
