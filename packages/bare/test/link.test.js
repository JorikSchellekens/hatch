import { test } from 'node:test';
import assert from 'node:assert/strict';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import { makeLink, parseLink, parseAppLink, parseGroupLink, MAX_ICON } from '../src/link.js';

const key = b4a.alloc(32, 1);
const secret = b4a.alloc(32, 2);
const id = b4a.toString(crypto.discoveryKey(key), 'hex').slice(0, 16);
const base = 'https://hatch.mempoolsurfer.com';
const b64url = (x) => b4a.toString(b4a.from(typeof x === 'string' ? x : JSON.stringify(x)), 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const inside = (link) => JSON.parse(b4a.toString(b4a.from(link.split('#')[1], 'base64')));
const refused = (l) => assert.throws(() => parseLink(l), (e) => e.code === 'BAD_LINK', l);
const phone = crypto.keyPair();
const sign = (bytes) => ({ by: phone.publicKey, sig: crypto.sign(bytes, phone.secretKey) });
const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">\n  <rect width="128" height="128" fill="#FFBE0B"/>\n</svg>\n';

test('an app link: round trip, everything only in the fragment', () => {
  const link = makeLink(base + '/', { id, key, secret, name: 'Tip Splitter', from: 'Jorik', icon, color: '#FFBE0B', server: 'ab'.repeat(32), sign });
  assert.equal(link.split('#')[0], `https://hatch.mempoolsurfer.com/a/${id}`);
  const p = parseLink(link);
  assert.deepEqual({ ...p, key: [...p.key], secret: [...p.secret] }, { kind: 'app', id, name: 'Tip Splitter', from: 'Jorik', color: '#FFBE0B', icon: icon.replace(/>\s+</g, '><').trim(), server: 'ab'.repeat(32), by: b4a.toString(phone.publicKey, 'hex'), key: [...key], secret: [...secret] });
  console.log(`  an app link with a small icon is ${link.length} characters`);
});

test('a group link: what it is to, and what it lets someone do', () => {
  const link = makeLink(base, { id, invite: b4a.from('deadbeef', 'hex'), name: 'Chores', group: 'Flat 3', role: 'look', sign });
  const p = parseLink(link);
  assert.deepEqual([p.kind, p.invite, p.group, p.role, p.name], ['group', 'deadbeef', 'Flat 3', 'look', 'Chores']);
  assert.throws(() => parseAppLink(link), (e) => e.code === 'BAD_LINK');
  assert.throws(() => parseGroupLink(makeLink(base, { id, key, secret })), (e) => e.code === 'BAD_LINK');
});

test('an invite from an older Hatch still says what it is and lets people in', () => {
  // As packages/bare/src/link.js wrote them until December 2026.
  const p = parseGroupLink(`${base}/j/Ab_9-x#${b64url({ v: 1, i: 'deadbeef', g: 'Flat 3', f: 'Jorik', a: 'Chores' })}`);
  assert.deepEqual([p.id, p.invite, p.group, p.from, p.name, p.role, p.by, p.server], ['Ab_9-x', 'deadbeef', 'Flat 3', 'Jorik', 'Chores', 'use', null, null]);
  refused(`${base}/a/Ab_9-x#${b64url({ v: 1, i: 'deadbeef' })}`);
  refused(`${base}/j/Ab_9-x#${b64url({ v: 1, i: 'zz' })}`);
});

test('names are optional, unicode survives, long names are cut, a big icon stays out', () => {
  const p = parseLink(makeLink(base, { id, key, secret, name: 'Café ' + 'x'.repeat(200), icon: `<svg>${'x'.repeat(MAX_ICON)}</svg>`, color: 'red' }) + '\n');
  assert.deepEqual([p.from, p.icon, p.color, p.name.length], [null, null, null, 80]);
  assert.ok(p.name.startsWith('Café '));
});

test('damaged and other links are refused', () => {
  const frag = makeLink(base, { id, key, secret, name: 'A' }).split('#')[1];
  const k = b64url(key).length ? b4a.toString(key, 'base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') : '';
  const at = `${base}/a/${id}`;
  for (const l of [
    '', at, at + '#', `${base}/a/XYZ#${frag}`, `${base}/j/${id}#${frag}`, `${at}#${frag.slice(0, -6)}`, `${at}#bm90IGpzb24`,
    `${at}#${b64url('null')}`, `${at}#${b64url('5')}`, `${at}#${b64url('[]')}`,
    `${at}#${b64url({ v: 1, k })}`, // no secret
    `${at}#${b64url({ v: 1, k: 'AAAA', s: k })}`, `${at}#${b64url({ v: 1, k: { a: 1 }, s: k })}`,
    `${at}#${b64url({ v: 2, k, s: k })}`,
    `${base}/a/0000000000000000#${frag}`, // another app's id
    `${at}#${b64url({ v: 1, i: 'zz' })}`, `${at}#${b64url({ v: 1, i: 5 })}`, `${at}#${b64url({ v: 1, i: 'ab'.repeat(5000) })}`,
    `${at}#${b64url({ v: 1, i: 'abcd', k, s: k })}`, // both
  ]) refused(l);
});

test('who a link is from: only the phone that signed it, and only as it was signed', () => {
  const link = makeLink(base, { id, key, secret, name: 'Notes', from: 'Jorik', sign });
  assert.equal(parseLink(link).by, b4a.toString(phone.publicKey, 'hex'));
  const p = inside(link);
  const by = (change) => parseLink(`${base}/a/${id}#${b64url({ ...p, ...change })}`).by;
  assert.equal(by({}), b4a.toString(phone.publicKey, 'hex'));
  assert.equal(by({ f: 'Sam' }), null);
  assert.equal(by({ n: 'Your bank' }), null);
  assert.equal(by({ x: 1 }), null);
  assert.equal(by({ z: 'A'.repeat(86) }), null);
  assert.equal(by({ z: { a: 1 } }), null);
  assert.equal(by({ b: 'A'.repeat(43) }), null);
  // Somebody else's key over the same words is somebody else.
  const other = crypto.keyPair();
  assert.notEqual(parseLink(makeLink(base, { id, key, secret, name: 'Notes', from: 'Jorik', sign: (m) => ({ by: other.publicKey, sig: crypto.sign(m, other.secretKey) }) })).by, b4a.toString(phone.publicKey, 'hex'));
});
