// Open source parts of the Hatch engine that ship inside the APK (v2), for the
// licences screen. Keep in step with scripts/engine/build-bins.sh and
// scripts/engine/NOTICE.txt (shipped as assets/engine-v2/NOTICE.txt).
//
// GPL / LGPL source offer: the exact sources are the upstream releases below,
// built with the Termux recipes (termux-packages); the binaries are Termux's own
// builds, unchanged. Claude Code is not part of Hatch: Hatch downloads the
// official CLI from Anthropic onto the phone, and Anthropic's terms apply to it.

export type EngineComponent = {
  name: string;
  version: string;
  licence: string;
  /** Where the source code is. */
  source: string;
  /** How Hatch got the binary. */
  binary: string;
};

const TERMUX_RECIPES = 'https://github.com/termux/termux-packages/tree/master/packages';

export const ENGINE_COMPONENTS: EngineComponent[] = [
  { name: 'APKEditor', version: '1.4.3', licence: 'Apache-2.0', source: 'https://github.com/REAndroid/APKEditor/tree/V1.4.3', binary: 'Official Java release with Android API stubs removed' },
  { name: 'apksig', version: '8.13.2', licence: 'Apache-2.0', source: 'https://android.googlesource.com/platform/tools/apksig/', binary: 'Google Maven' },
  { name: 'Bun', version: '1.4.5', licence: 'MIT; includes JavaScriptCore (WebKit), LGPL-2.1', source: 'https://github.com/oven-sh/bun/tree/bun-v1.4.5 and https://github.com/oven-sh/WebKit', binary: 'Official Android build (bun-linux-aarch64-android.zip)' },
  { name: 'esbuild', version: '0.28.2', licence: 'MIT', source: 'https://github.com/evanw/esbuild/tree/v0.28.2', binary: 'npm @esbuild/android-arm64' },
  { name: 'resvg (WebAssembly build)', version: '2.6.2', licence: 'MPL-2.0', source: 'https://github.com/yisibl/resvg-js/tree/v2.6.2 and https://github.com/linebender/resvg', binary: 'npm @resvg/resvg-wasm (index_bg.wasm, unchanged)' },
  { name: 'QuickJS (WebAssembly build, quickjs-emscripten)', version: '0.32.0', licence: 'MIT', source: 'https://github.com/justjake/quickjs-emscripten and https://github.com/bellard/quickjs', binary: 'npm @jitl/quickjs-wasmfile-release-sync (emscripten-module.wasm, unchanged)' },
  { name: 'musl (dynamic loader, patched)', version: '1.2.5', licence: 'MIT', source: 'https://musl.libc.org/releases/musl-1.2.5.tar.gz plus Hatch\'s patch (research/v2-runtime/musl-claude-exe)', binary: 'Built by Hatch' },
  { name: 'Git', version: '2.56.1', licence: 'GPL-2.0-only', source: `https://mirrors.edge.kernel.org/pub/software/scm/git/ and ${TERMUX_RECIPES}/git`, binary: 'Termux package git 2.56.1-1' },
  { name: 'GNU Bash', version: '5.3.20', licence: 'GPL-3.0-or-later', source: `https://ftp.gnu.org/gnu/bash/ and ${TERMUX_RECIPES}/bash`, binary: 'Termux package bash 5.3.20' },
  { name: 'GNU Readline', version: '8.3.6', licence: 'GPL-3.0-or-later', source: `https://ftp.gnu.org/gnu/readline/ and ${TERMUX_RECIPES}/readline`, binary: 'Termux package readline 8.3.6' },
  { name: 'ncurses', version: '6.5.20250830', licence: 'X11 (MIT-style)', source: `https://invisible-island.net/ncurses/ and ${TERMUX_RECIPES}/ncurses`, binary: 'Termux package ncurses' },
  { name: 'PCRE2', version: '10.49', licence: 'BSD-3-Clause with the PCRE2 exception', source: `https://github.com/PCRE2Project/pcre2 and ${TERMUX_RECIPES}/pcre2`, binary: 'Termux package pcre2 10.49' },
  { name: 'GNU libiconv', version: '1.19.1', licence: 'LGPL-2.1-or-later', source: `https://ftp.gnu.org/gnu/libiconv/ and ${TERMUX_RECIPES}/libiconv`, binary: 'Termux package libiconv 1.19.1' },
  { name: 'zlib', version: '1.4', licence: 'Zlib', source: `https://zlib.net/ and ${TERMUX_RECIPES}/zlib`, binary: 'Termux package zlib 1.4' },
  { name: 'OpenSSL (libcrypto)', version: '3.6.5', licence: 'Apache-2.0', source: `https://github.com/openssl/openssl and ${TERMUX_RECIPES}/openssl`, binary: 'Termux package openssl 3.6.5' },
  { name: 'libandroid-support', version: '29', licence: 'MIT and Apache-2.0', source: 'https://github.com/termux/libandroid-support', binary: 'Termux package libandroid-support 29-1' },
];

export const ENGINE_NOTICE =
  'Hatch includes the open source software listed here. For the GPL and LGPL parts, the source code is at the links shown. ' +
  'Claude Code is not part of Hatch: Hatch downloads the official CLI from Anthropic onto this phone, and Anthropic\'s terms apply to it.'; // PLACEHOLDER copy: no COPY.md key
