// Sound ends with the screen that plays it, and with its app; it goes on through a new version.
// expo-audio's Android side is faked by its own rules: remove() only forgets the player (AudioModule.kt
// removePlayer), release() ends the sound (BaseAudioPlayer.sharedObjectDidRelease).
import { beforeEach, expect, test } from 'bun:test';
import { bundle, mount, React, settle } from './fabric';

const { Keeper, KeepPlace, keptReact } = await import('../../../../packages/kit/src/keep');
const { keptLibrary } = await import('../keptLibrary');
const { detachApp, releaseApp, ownersOf } = await import('../resources');
const jsxRuntime = await import('react/jsx-runtime');

let sounding: string[] = [];
let calls: string[] = [];
let app: any = {};

class Player {
  gone = false;
  constructor(public src: string) {}
  play() {
    sounding.push(this.src);
  }
  pause() {
    if (this.gone) throw new Error('released');
    calls.push(`pause ${this.src}`);
    sounding = sounding.filter((s) => s !== this.src);
  }
  remove() {
    calls.push(`remove ${this.src}`);
  }
  release() {
    this.gone = true;
    calls.push(`release ${this.src}`);
    sounding = sounding.filter((s) => s !== this.src);
  }
  async replaceAsync(src: string) {
    sounding = sounding.map((s) => (s === this.src ? src : s));
    this.src = src;
  }
}
const make = (src: string) => new Player(src);
const audio = { createAudioPlayer: make, createAudioPlaylist: ({ sources }: any) => make(sources.join('+')), useAudioPlayer: make };
const video = { createVideoPlayer: make, useVideoPlayer: make };

/** The app as MiniAppHost runs it: close() is its surface going away. */
function open(id = 'a') {
  const keeper = new Keeper(ownersOf(id));
  const s = mount();
  const react = keptReact(React);
  const modules: Record<string, any> = {
    react: { ...react, default: react },
    'react/jsx-runtime': jsxRuntime,
    'react/jsx-dev-runtime': { Fragment: jsxRuntime.Fragment, jsxDEV: (t: any, p: any, k: any) => (jsxRuntime as any).jsx(t, p, k) },
    'expo-audio': keptLibrary(id, 'expo-audio', audio),
    'expo-video': keptLibrary(id, 'expo-video', video),
    hatch: { app, default: { app }, __esModule: true },
  };
  return {
    async show(code: string) {
      const built = await bundle(code);
      const v = keeper.evaluate((api) => {
        const module = { exports: {} as any };
        new Function('require', 'module', 'exports', built)((n: string) => (n === '@hatch/keep' ? api : (modules[n] ?? {})), module, module.exports);
        return module.exports.default;
      }, false);
      keeper.show(v.version, 'keep');
      s.render(React.createElement(KeepPlace, { keeper, version: keeper.current!.n, children: React.createElement(v.result) }));
      await settle();
      keeper.settle(); // versions.ts, once the new version is on screen
      await settle();
    },
    async close() {
      s.stop();
      keeper.end();
      releaseApp(id);
      await settle();
    },
  };
}

const APP = (song = 'song', extra = '') => `
import { useState } from 'react';
import { useAudioPlayer } from 'expo-audio';
import { useVideoPlayer } from 'expo-video';
import hatch from 'hatch';
function Sound() { hatch.app.player = useAudioPlayer('${song}'); return null; }
function Film() { hatch.app.film = useVideoPlayer('film'); return null; }
export default function App() {
  const [on, setOn] = useState(true);
  hatch.app.setOn = setOn;
  ${extra}
  return on ? <><Sound /><Film /></> : null;
}`;

beforeEach(() => {
  sounding = [];
  calls = [];
  app = {};
});

test('leaving the screen that plays it stops the sound and the video, then lets go of them', async () => {
  const a = open();
  await a.show(APP());
  app.player.play();
  app.film.play();
  app.setOn(false);
  await settle();
  expect(sounding).toEqual([]);
  expect(calls.filter((c) => c.endsWith('song'))).toEqual(['pause song', 'release song']);
  expect(calls.filter((c) => c.endsWith('film'))).toEqual(['pause film', 'release film']);
  await a.close();
});

test('closing the app stops them', async () => {
  const a = open();
  await a.show(APP());
  app.player.play();
  app.film.play();
  await a.close();
  expect(sounding).toEqual([]);
});

test('a new version of the app does not touch what plays', async () => {
  const a = open();
  await a.show(APP());
  app.player.play();
  app.film.play();
  await a.show(APP('song', 'const title = 2;'));
  expect(sounding).toEqual(['song', 'film']);
  expect(calls).toEqual([]);
  await a.close();
  expect(sounding).toEqual([]);
});

test('a new version with another sound ends the old one', async () => {
  const a = open();
  await a.show(APP());
  app.player.play();
  await a.show(APP('other'));
  expect(sounding).toEqual([]);
  expect(app.player.src).toBe('other');
  await a.close();
});

test('a player made without a hook ends with its app, not with another app', () => {
  const lib = (id: string) => keptLibrary(id, 'expo-audio', audio) as typeof audio;
  lib('a').createAudioPlayer('one').play();
  lib('a').createAudioPlaylist({ sources: ['x', 'y'] }).play();
  lib('b').createAudioPlayer('two').play();
  releaseApp('a');
  expect(sounding).toEqual(['two']);
  const before = detachApp('b'); // a fresh start
  before.release();
  expect(sounding).toEqual([]);
});

test('remove() stops the sound, and neither it nor release() leaves anything for the close', () => {
  const lib = keptLibrary('a', 'expo-audio', audio) as typeof audio;
  for (const end of ['remove', 'release'] as const) {
    const p = lib.createAudioPlayer(end);
    p.play();
    p[end]();
    expect(sounding).toEqual([]);
  }
  calls = [];
  releaseApp('a');
  expect(calls).toEqual([]);
});

test('speech stops with the app that is speaking, and only while it speaks', () => {
  let stops = 0;
  let last: any;
  const real = { speak: (_t: string, o: any) => (last = o), stop: async () => void stops++ };
  const speech = keptLibrary('a', 'expo-speech', real) as any;
  const done: string[] = [];
  speech.speak('hello', { onDone: () => done.push('hello') });
  last.onDone();
  releaseApp('a');
  expect([stops, done]).toEqual([0, ['hello']]);
  speech.speak('again');
  releaseApp('a');
  expect(stops).toBe(1);
});
