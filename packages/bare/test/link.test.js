import { test } from 'node:test';
import assert from 'node:assert/strict';
import b4a from 'b4a';
import { makeLink, parseLink, makeShareLink, parseShareLink } from '../src/link.js';

const key = b4a.alloc(32, 1);
const secret = b4a.alloc(32, 2);
const base = 'https://hatch.mempoolsurfer.com';
const b64url = (obj) => b4a.toString(b4a.from(JSON.stringify(obj)), 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test('share link: round trip, secret only in the fragment', () => {
  const link = makeShareLink(base + '/', { id: '0123456789abcdef', key, secret, name: 'Tip Splitter', from: 'Jorik' });
  assert.ok(link.startsWith('https://hatch.mempoolsurfer.com/a/0123456789abcdef#'));
  const p = parseShareLink(link);
  assert.equal(p.id, '0123456789abcdef');
  assert.deepEqual([...p.key], [...key]);
  assert.deepEqual([...p.secret], [...secret]);
  assert.equal(p.name, 'Tip Splitter');
  assert.equal(p.from, 'Jorik');
  const [before, after] = link.split('#');
  assert.equal(before, 'https://hatch.mempoolsurfer.com/a/0123456789abcdef', 'the path carries only the share id');
  assert.ok(after.length > 0);
  console.log(`  share link is ${link.length} characters`);
});

test('share link: names are optional, unicode survives, long names are cut', () => {
  const p = parseShareLink(makeShareLink(base, { id: 'ffffffffffffffff', key, secret, name: 'Café ' + 'x'.repeat(200) }));
  assert.equal(p.from, null);
  assert.ok(p.name.startsWith('Café '));
  assert.equal(p.name.length, 80);
  // Trailing whitespace from a chat app is fine.
  assert.equal(parseShareLink(makeShareLink(base, { id: 'ffffffffffffffff', key, secret }) + '\n').name, null);
});

test('share link: rejects other links and damaged ones', () => {
  const good = makeShareLink(base, { id: '0123456789abcdef', key, secret, name: 'A' });
  const frag = good.split('#')[1];
  const k = b4a.toString(key, 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const bad = [
    '',
    'https://hatch.mempoolsurfer.com/a/0123456789abcdef',
    'https://hatch.mempoolsurfer.com/a/0123456789abcdef#',
    'https://hatch.mempoolsurfer.com/a/XYZ#' + frag,
    'https://hatch.mempoolsurfer.com/j/0123456789abcdef#' + frag,
    'https://hatch.mempoolsurfer.com/a/0123456789abcdef#' + frag.slice(0, -6),
    'https://hatch.mempoolsurfer.com/a/0123456789abcdef#bm90IGpzb24',
    // The key without the secret: useless.
    'https://hatch.mempoolsurfer.com/a/0123456789abcdef#' + b64url({ v: 1, k }),
    // A short key.
    'https://hatch.mempoolsurfer.com/a/0123456789abcdef#' + b64url({ v: 1, k: 'AAAA', s: k }),
    // An unknown version.
    'https://hatch.mempoolsurfer.com/a/0123456789abcdef#' + b64url({ v: 2, k, s: k }),
  ];
  for (const l of bad) assert.throws(() => parseShareLink(l), (e) => e.code === 'BAD_LINK', l);
});

test('invite links and share links do not cross', () => {
  const invite = makeLink(base, { id: 'abcdef0123456789', invite: 'deadbeef', group: 'Trip' });
  assert.throws(() => parseShareLink(invite), (e) => e.code === 'BAD_LINK');
  const share = makeShareLink(base, { id: '0123456789abcdef', key, secret });
  assert.throws(() => parseLink(share), (e) => e.code === 'BAD_LINK');
  assert.equal(parseLink(invite).group, 'Trip');
});
