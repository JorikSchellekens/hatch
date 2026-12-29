// v2 engine (SPEC 1 "Runtime", 11 "Then" item 6): packs the bundled runtime into the APK.
// - jniLibs: bun, esbuild, git, bash, libclaudeexe.so (patched musl loader) and their
//   libraries, from build/engine-bins (scripts/engine/fetch-bins.sh). Android only lets
//   an app execute files from nativeLibraryDir, so they must be extracted on install
//   (useLegacyPackaging) and must not be stripped.
// - assets/engine-v2/hatchd: hatchd as one file built with `bun build`, plus tools.mjs,
//   types.json (the type pack for the typecheck, SPEC 4.4), resvg.wasm (icons), and
//   smokeRun.js with quickjs.wasm (evaluates bundles for the smoke check).
// - Auto Backup rules: only shared prefs are included, so Claude's sign-in and sessions
//   (files/home), the engine (files/engine, about 400 MB) and the hatchd token never go
//   to Google backup. People's apps are not in it either: Hatch's own backup keeps them
//   (SPEC 13). Its recovery code is a shared pref, so Google may only take these when it
//   encrypts them with the screen lock (disableIfNoEncryptionCapabilities, clientSideEncryption).
// Claude Code itself is never packed: the phone downloads it (EngineV2.kt).
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { copyBare } = require('./withHatchBare');
const { withAndroidManifest, withGradleProperties, withDangerousMod, AndroidConfig } = require('expo/config-plugins');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BINS = path.join(REPO_ROOT, 'build/engine-bins/lib/arm64-v8a');

function withEngineBins(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dest = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/jniLibs/arm64-v8a');
      fs.rmSync(dest, { recursive: true, force: true });
      if (!fs.existsSync(BINS)) {
        if (process.env.HATCH_ENGINE_BINS === 'skip') {
          console.warn('withHatchEngine: no engine binaries (HATCH_ENGINE_BINS=skip); the v2 engine will fall back to Termux.');
        } else {
          throw new Error('withHatchEngine: build/engine-bins missing. Run scripts/engine/fetch-bins.sh (or set HATCH_ENGINE_BINS=skip).');
        }
      } else {
        fs.mkdirSync(dest, { recursive: true });
        for (const f of fs.readdirSync(BINS)) fs.copyFileSync(path.join(BINS, f), path.join(dest, f));
      }
      // Bare runtime, its addons and the bundle (groups, app workers).
      copyBare(cfg.modRequest.platformProjectRoot);

      const assets = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/assets/engine-v2');
      fs.rmSync(assets, { recursive: true, force: true });
      const out = path.join(assets, 'hatchd');
      fs.mkdirSync(out, { recursive: true });
      execFileSync('bun', [path.join(REPO_ROOT, 'hatchd/build-v2.mjs'), path.join(REPO_ROOT, 'hatchd/src/index.mjs'), path.join(out, 'hatchd.js')], {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      // The smoke check's interpreter, a process of its own (hatchd/src/smokeRun.mjs).
      execFileSync('bun', [path.join(REPO_ROOT, 'hatchd/build-v2.mjs'), path.join(REPO_ROOT, 'hatchd/src/smokeRun.mjs'), path.join(out, 'smokeRun.js')], {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      fs.copyFileSync(require.resolve('@jitl/quickjs-wasmfile-release-sync/wasm', { paths: [path.join(REPO_ROOT, 'hatchd')] }), path.join(out, 'quickjs.wasm'));
      fs.copyFileSync(path.join(REPO_ROOT, 'hatchd/engine/tools.mjs'), path.join(out, 'tools.mjs'));
      // The app-copy MCP tools run as their own small process next to hatchd.js (apkCopy.mjs).
      fs.copyFileSync(path.join(REPO_ROOT, 'hatchd/src/apkCopyTools.mjs'), path.join(out, 'apkCopyTools.mjs'));
      // resvg (WebAssembly), next to hatchd.js: hatchd draws full icons and glyph masks with it (hatchd/src/iconart.mjs).
      fs.copyFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm', { paths: [path.join(REPO_ROOT, 'hatchd')] }), path.join(out, 'resvg.wasm'));
      // The type pack next to hatchd.js: the typecheck before a change goes live (SPEC 4.4).
      execFileSync('node', [path.join(REPO_ROOT, 'hatchd/types/build-pack.mjs'), path.join(out, 'types.json')], {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      fs.copyFileSync(path.join(REPO_ROOT, 'scripts/engine/NOTICE.txt'), path.join(assets, 'NOTICE.txt'));

      const xml = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(xml, { recursive: true });
      fs.writeFileSync(path.join(xml, 'hatch_data_extraction_rules.xml'), DATA_EXTRACTION_RULES);
      fs.writeFileSync(path.join(xml, 'hatch_backup_rules.xml'), FULL_BACKUP_CONTENT);
      return cfg;
    },
  ]);
}

// Keeps expo-secure-store's rules (shared prefs except SecureStore). Nothing in the
// "file" domain is included, so files/home (Claude's sign-in and sessions),
// files/engine and files/hatchd-token are never backed up. Lint rejects excludes
// outside an include.
const EXCLUDES = `
    <exclude domain="sharedpref" path="SecureStore"/>
    <!-- No file domain is included: files/home (Claude), files/engine and hatchd-token stay out of backup. -->`;
const DATA_EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!-- Auto Backup, Android 12 and higher. Written by app/plugins/withHatchEngine.js. -->
<data-extraction-rules>
  <cloud-backup disableIfNoEncryptionCapabilities="true">
    <include domain="sharedpref" path="."/>${EXCLUDES}
  </cloud-backup>
  <device-transfer>
    <include domain="sharedpref" path="."/>${EXCLUDES}
  </device-transfer>
</data-extraction-rules>
`;
const FULL_BACKUP_CONTENT = `<?xml version="1.0" encoding="utf-8"?>
<!-- Auto Backup, Android 11 and lower. Written by app/plugins/withHatchEngine.js. -->
<full-backup-content>
  <include domain="sharedpref" path="." requireFlags="clientSideEncryption"/>${EXCLUDES}
</full-backup-content>
`;

function withEngineManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$['android:extractNativeLibs'] = 'true';
    app.$['android:allowBackup'] = 'true';
    app.$['android:dataExtractionRules'] = '@xml/hatch_data_extraction_rules';
    app.$['android:fullBackupContent'] = '@xml/hatch_backup_rules';
    const replace = new Set((app.$['tools:replace'] || '').split(',').filter(Boolean));
    for (const a of ['android:dataExtractionRules', 'android:fullBackupContent', 'android:extractNativeLibs']) replace.add(a);
    app.$['tools:replace'] = [...replace].join(',');
    return cfg;
  });
}

const NO_STRIP = ['libbun.so', 'libesbuild.so', 'libtgit.so', 'libtbash.so', 'libclaudeexe.so'];

function withEngineGradle(config) {
  return withGradleProperties(config, (cfg) => {
    const drop = new Set(['expo.useLegacyPackaging', 'android.packagingOptions.doNotStrip']);
    const props = cfg.modResults.filter((p) => !(p.type === 'property' && drop.has(p.key)));
    // Extract .so files on install: the engine's executables must exist as files in nativeLibraryDir.
    props.push({ type: 'property', key: 'expo.useLegacyPackaging', value: 'true' });
    props.push({ type: 'property', key: 'android.packagingOptions.doNotStrip', value: NO_STRIP.map((f) => `**/${f}`).join(',') });
    cfg.modResults = props;
    return cfg;
  });
}

module.exports = function withHatchEngine(config) {
  return withEngineGradle(withEngineManifest(withEngineBins(config)));
};
