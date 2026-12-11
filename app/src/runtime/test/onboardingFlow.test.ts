import { describe, expect, test } from 'bun:test';
import {
  CARD_CHANGES,
  FIRST_LOOK,
  SHIPPED_APPS,
  STEPS,
  applyChange,
  decideStart,
  dots,
  matchChange,
  nextStep,
  prevStep,
  ownAppCount,
  resumeStep,
  skipTour,
  visibleSteps,
  type Facts,
  type Step,
} from '../../onboarding/flow';

const fresh: Facts = { files: false, signedIn: null, isHome: false, extrasSeen: false, tour: false };
const setUp: Facts = { files: true, signedIn: true, isHome: true, extrasSeen: true, tour: true };

function walk(f: Facts, from: Step = 'hello'): Step[] {
  const out: Step[] = [from];
  let s = from;
  while (s !== 'first') {
    s = nextStep(s, f);
    out.push(s);
  }
  return out;
}

describe('step order', () => {
  test('a fresh phone sees every step, teaching before setup, the first app last', () => {
    expect(walk(fresh)).toEqual([...STEPS]);
  });

  test('files comes before anything that needs the engine', () => {
    const v = visibleSteps(fresh);
    expect(v.indexOf('files')).toBeLessThan(v.indexOf('talk'));
    expect(v.indexOf('files')).toBeLessThan(v.indexOf('signin'));
  });

  test('done setup steps hide themselves', () => {
    const f: Facts = { ...fresh, files: true, signedIn: true, isHome: true };
    const v = visibleSteps(f);
    expect(v).not.toContain('files');
    expect(v).not.toContain('signin');
    expect(v).not.toContain('home');
    expect(v).toContain('extras');
  });

  test('signed in unknown (engine not running yet) still shows sign in', () => {
    expect(visibleSteps({ ...fresh, signedIn: null })).toContain('signin');
    expect(visibleSteps({ ...fresh, signedIn: false })).toContain('signin');
  });

  test('the tour again only teaches: no setup, no permissions', () => {
    expect(walk(setUp)).toEqual(['hello', 'talk', 'change', 'actions', 'rules', 'rescue', 'yours', 'first']);
  });

  test('the tour again still offers what is missing, except the permission list', () => {
    const v = visibleSteps({ ...setUp, isHome: false, signedIn: false, extrasSeen: false });
    expect(v).toContain('home');
    expect(v).toContain('signin');
    expect(v).not.toContain('extras');
  });

  test('first stays first', () => {
    expect(nextStep('first', fresh)).toBe('first');
  });
});

describe('back', () => {
  test('back goes to the shown step before, never to a done setup step', () => {
    expect(prevStep('hello', fresh)).toBeNull();
    expect(prevStep('talk', fresh)).toBe('files');
    expect(prevStep('talk', { ...fresh, files: true })).toBe('hello');
    expect(prevStep('first', setUp)).toBe('yours');
  });
});

describe('skip', () => {
  test('skip from any teaching scene lands on the next setup step', () => {
    expect(skipTour('hello', fresh)).toBe('files');
    expect(skipTour('talk', fresh)).toBe('signin');
    expect(skipTour('yours', fresh)).toBe('signin');
  });

  test('skip never skips a setup step that is still needed', () => {
    expect(skipTour('change', { ...fresh, files: true, signedIn: true })).toBe('extras');
    expect(skipTour('change', { ...fresh, files: true, signedIn: true, extrasSeen: true })).toBe('home');
  });

  test('skip with everything set up goes to the finale', () => {
    expect(skipTour('hello', setUp)).toBe('first');
    expect(skipTour('rules', setUp)).toBe('first');
  });
});

describe('resume', () => {
  test('resumes where it was left', () => {
    expect(resumeStep('rules', fresh)).toBe('rules');
    expect(resumeStep('extras', fresh)).toBe('extras');
  });

  test('a saved setup step that got done meanwhile moves on', () => {
    // Left for the files screen, allowed it, Hatch was killed: resume after it.
    expect(resumeStep('files', { ...fresh, files: true })).toBe('talk');
    expect(resumeStep('home', { ...fresh, isHome: true })).toBe('first');
  });

  test('nothing saved, or junk saved, starts at hello', () => {
    expect(resumeStep(null, fresh)).toBe('hello');
    expect(resumeStep('nope', fresh)).toBe('hello');
    expect(resumeStep(42, fresh)).toBe('hello');
  });
});

describe('dots', () => {
  test('one dot per visible step, the current one lit', () => {
    expect(dots('hello', fresh)).toEqual({ count: STEPS.length, index: 0 });
    expect(dots('first', fresh)).toEqual({ count: STEPS.length, index: STEPS.length - 1 });
  });

  test('a step that just hid itself lights the next one', () => {
    const f = { ...fresh, files: true };
    const d = dots('files', f);
    expect(d.count).toBe(STEPS.length - 1);
    expect(visibleSteps(f)[d.index]).toBe('talk');
  });
});

describe('fresh install detection', () => {
  test('no flag, no apps of their own: onboarding from hello', () => {
    expect(decideStart({ onboarded: false, tourRequested: false, savedStep: null, ownApps: 0 })).toEqual({ show: 'onboarding', step: 'hello' });
  });

  test('no flag and the folder cannot be read yet (fresh install): onboarding', () => {
    expect(decideStart({ onboarded: false, tourRequested: false, savedStep: null, ownApps: null })).toEqual({ show: 'onboarding', step: 'hello' });
  });

  test('an unfinished first run resumes', () => {
    expect(decideStart({ onboarded: false, tourRequested: false, savedStep: 'change', ownApps: 0 })).toEqual({ show: 'onboarding', step: 'change' });
  });

  test('onboarded: straight home, nothing offered', () => {
    expect(decideStart({ onboarded: true, tourRequested: false, savedStep: 'talk', ownApps: 9 })).toEqual({ show: 'home', markOnboarded: false, offerTour: false });
  });

  test('no flag but apps of their own (an existing user): home, marked, offered the tour once', () => {
    expect(decideStart({ onboarded: false, tourRequested: false, savedStep: null, ownApps: 3 })).toEqual({ show: 'home', markOnboarded: true, offerTour: true });
  });

  test('the tour asked for wins over everything', () => {
    expect(decideStart({ onboarded: true, tourRequested: true, savedStep: null, ownApps: 5 })).toEqual({ show: 'tour' });
  });

  test('shipped apps do not count as the owner\'s', () => {
    expect(ownAppCount(['home', 'automations', 'swapshop', 'trip-split', 'chores', 'shopping-list', 'group-chat'])).toBe(0);
    expect(ownAppCount(['home', 'water'])).toBe(1);
    expect(ownAppCount(null)).toBeNull();
  });

  test('the shipped list is exactly what bundle:defaults ships', () => {
    const script: string = require('../../../../package.json').scripts['bundle:defaults'];
    const ids = script.split(/\s+/).filter((a) => /^(apps-default|examples)\//.test(a)).map((a) => a.split('/').pop());
    expect([...SHIPPED_APPS].sort()).toEqual(ids.sort());
  });
});

describe('the live card', () => {
  test('each change toggles, so asking twice puts it back', () => {
    for (const c of CARD_CHANGES) expect(applyChange(applyChange(FIRST_LOOK, c), c)).toEqual(FIRST_LOOK);
  });

  test('changes stack', () => {
    const l = applyChange(applyChange(FIRST_LOOK, 'blue'), 'bigger');
    expect(l).toEqual({ ...FIRST_LOOK, tone: 'blue', big: true });
  });

  test('what was said picks the matching change', () => {
    expect(matchChange('make it blue please')).toEqual({ change: 'blue', guessed: false });
    expect(matchChange('Bigger buttons')).toEqual({ change: 'bigger', guessed: false });
    expect(matchChange('rounder corners')).toEqual({ change: 'round', guessed: false });
    expect(matchChange('dark mode')).toEqual({ change: 'dark', guessed: false });
    expect(matchChange('more orange')).toEqual({ change: 'sunset', guessed: false });
  });

  test('anything else still changes something: the next one not tried', () => {
    expect(matchChange('add a confetti cannon')).toEqual({ change: 'blue', guessed: true });
    expect(matchChange('make it fancy', ['blue', 'bigger'])).toEqual({ change: 'round', guessed: true });
    expect(matchChange('again', [...CARD_CHANGES]).guessed).toBe(true);
  });
});
