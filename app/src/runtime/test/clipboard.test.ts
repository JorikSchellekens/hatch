import { describe, expect, test } from 'bun:test';
import { gateClipboard } from '../clipboard';

const fake = () => {
  const calls: string[] = [];
  return {
    calls,
    lib: {
      getStringAsync: async () => (calls.push('get'), 'copied text'),
      getUrlAsync: async () => (calls.push('url'), 'https://x'),
      getImageAsync: async () => (calls.push('img'), { data: 'b64' }),
      setStringAsync: async (s: string) => (calls.push(`set ${s}`), true),
      hasStringAsync: async () => (calls.push('has'), true),
      addClipboardListener: () => ({ remove() {} }),
      ContentType: { PLAIN_TEXT: 'plain-text' },
    },
  };
};

describe('expo-clipboard in mini-apps', () => {
  test('reading asks; copying and has* do not', async () => {
    const { lib, calls } = fake();
    let asked = 0;
    const c = gateClipboard(lib, async () => (asked++, true));
    expect(await c.setStringAsync('hi')).toBe(true);
    expect(await c.hasStringAsync()).toBe(true);
    expect(asked).toBe(0);
    expect(await c.getStringAsync()).toBe('copied text');
    expect(await c.getUrlAsync()).toBe('https://x');
    expect(asked).toBe(2);
    expect(c.ContentType).toBe(lib.ContentType);
    expect(calls).toEqual(['set hi', 'has', 'get', 'url']);
  });

  test('No rejects with ERR_HATCH_NOT_ALLOWED and never reads', async () => {
    const { lib, calls } = fake();
    const c = gateClipboard(lib, async () => false);
    await expect(c.getStringAsync()).rejects.toMatchObject({ code: 'ERR_HATCH_NOT_ALLOWED' });
    await expect(c.getImageAsync()).rejects.toMatchObject({ code: 'ERR_HATCH_NOT_ALLOWED' });
    expect(calls).toEqual([]);
  });

  test('a test run reads an empty clipboard without asking', async () => {
    const { lib, calls } = fake();
    let asked = 0;
    const c = gateClipboard(lib, async () => (asked++, true), true);
    expect(await c.getStringAsync()).toBe('');
    expect(await c.getUrlAsync()).toBeNull();
    expect(asked).toBe(0);
    expect(calls).toEqual([]);
  });
});
