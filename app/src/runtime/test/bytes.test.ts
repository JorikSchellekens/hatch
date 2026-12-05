import { describe, expect, test } from 'bun:test';
import { fromBase64, toBase64, utf8Decode, utf8Encode } from '../bytes';

describe('bytes', () => {
  test('base64 round trip matches Buffer for every length 0..300', () => {
    for (let n = 0; n <= 300; n++) {
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) b[i] = (i * 37 + n) & 255;
      const ours = toBase64(b);
      expect(ours).toBe(Buffer.from(b).toString('base64'));
      expect([...fromBase64(ours)]).toEqual([...b]);
    }
  });

  test('fromBase64 accepts empty, null and base64url', () => {
    expect(fromBase64('').length).toBe(0);
    expect(fromBase64(null).length).toBe(0);
    expect([...fromBase64('-_8')]).toEqual([...Buffer.from('+/8', 'base64')]);
  });

  test('utf8 matches Buffer, including astral characters', () => {
    const samples = ['', 'ping', 'café', '你好', 'a😀b', 'x'.repeat(1000)];
    for (const s of samples) {
      const enc = utf8Encode(s);
      expect([...enc]).toEqual([...Buffer.from(s, 'utf8')]);
      expect(utf8Decode(enc)).toBe(s);
    }
  });

  test('utf8Decode replaces invalid sequences', () => {
    expect(utf8Decode(Uint8Array.from([0x61, 0xff, 0x62]))).toBe('a�b');
    expect(utf8Decode(Uint8Array.from([0xe4, 0xbd]))).toBe('�');
  });
});
