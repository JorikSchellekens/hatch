// The groups engine's Group before the one data layer (953bb31 packages/bare/src/group.js),
// kept only to make old-format groups for legacy.test.js.
// One group: an encrypted Autobase whose view is a Hyperbee, plus this device's
// Hyperblobs core for files. Every member's device is an Autobase writer.
//
// Ops (what writers append) and the view keys they write:
//   meta     {t,name,appId,appName,creator,at}         meta            (first one only)
//   member   {t,device,writer,name,at}                 m/<device>, w/<writer>
//   invite   {t,id,publicKey,discoveryKey,expires,at}  i/<id>
//   uninvite {t,id}                                    i/<id> deleted
//   put      {t,c,id,v,at}                             c/<c>/<id> = {v,at,by,first}
//   patch    {t,c,id,v,at}                             fields merged into c/<c>/<id>
//   del      {t,c,id}                                  c/<c>/<id> deleted
//   app      {t,link,version,name,at}                  app             (creator only; the app's share link)
//   remove   {t,device}                                m/<device>.removed (creator only)
//   leave    {t}                                       m/<own device>.removed
//   moved    {t,key,sealed,at}                         moved           (creator only)
//   rekey    {t,device,writer,base}                    k/<device>      (after a move)
//   rename   {t,name}                                  meta.name       (creator only)
// apply() is deterministic and reads only the view, as Autobase requires.
import Autobase from 'autobase';
import Hyperbee from 'hyperbee';
import Hyperblobs from 'hyperblobs';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';

export const NAME_RE = /^[a-z][a-z0-9_-]{0,31}(\.[a-z][a-z0-9_-]{0,31}){0,3}$/;
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_VALUE = 64 * 1024;
const hex = (b) => b4a.toString(b, 'hex');

function openView(store) {
  return new Hyperbee(store.get('view'), { keyEncoding: 'utf-8', valueEncoding: 'json', extension: false });
}

async function get(view, key) {
  const n = await view.get(key);
  return n ? n.value : null;
}

/** The deterministic reducer. Exported for tests. */
export async function apply(nodes, view, host) {
  for (const node of nodes) {
    const op = node.value;
    if (!op || typeof op !== 'object') continue;
    const writer = hex(node.from.key);
    const meta = await get(view, 'meta');
    const device = await get(view, 'w/' + writer);
    const self = device ? await get(view, 'm/' + device) : null;
    const isCreator = meta && device === meta.creator;
    const active = self && !self.removed;
    if (op.t === 'meta') {
      if (meta || typeof op.creator !== 'string') continue;
      await view.put('meta', { name: String(op.name).slice(0, 80), appId: op.appId, appName: op.appName ?? null, creator: op.creator, at: op.at });
      await view.put('w/' + writer, op.creator);
      await view.put('m/' + op.creator, { name: String(op.memberName ?? '').slice(0, 40), writer, at: op.at, creator: true });
      continue;
    }
    if (!active) continue; // only current members change anything
    switch (op.t) {
      case 'member': {
        if (typeof op.device !== 'string' || typeof op.writer !== 'string' || op.writer.length !== 64) break;
        const old = await get(view, 'm/' + op.device);
        if (old && old.removed) break; // removed devices stay out
        await host.addWriter(b4a.from(op.writer, 'hex'), { indexer: false });
        await view.put('w/' + op.writer, op.device);
        await view.put('m/' + op.device, { name: String(op.name ?? '').slice(0, 40), writer: op.writer, at: op.at, by: device });
        break;
      }
      case 'invite':
        if (typeof op.id === 'string' && ID_RE.test(op.id)) {
          await view.put('i/' + op.id, { publicKey: op.publicKey, discoveryKey: op.discoveryKey, expires: op.expires, by: device, at: op.at });
        }
        break;
      case 'uninvite':
        if (typeof op.id === 'string') await view.del('i/' + op.id);
        break;
      case 'put':
      case 'patch': {
        if (!NAME_RE.test(op.c ?? '') || !ID_RE.test(op.id ?? '')) break;
        if (!op.v || typeof op.v !== 'object' || Array.isArray(op.v)) break;
        const key = `c/${op.c}/${op.id}`;
        const old = await get(view, key);
        if (op.t === 'patch' && !old) break;
        const v = op.t === 'patch' ? { ...old.v, ...op.v } : op.v;
        for (const k of Object.keys(v)) if (v[k] === null) delete v[k];
        await view.put(key, { v, at: typeof op.at === 'number' ? op.at : (old?.at ?? 0), by: device, first: old?.first ?? device });
        break;
      }
      case 'del':
        if (NAME_RE.test(op.c ?? '') && ID_RE.test(op.id ?? '')) await view.del(`c/${op.c}/${op.id}`);
        break;
      case 'app':
        if (isCreator && typeof op.link === 'string') await view.put('app', { link: op.link.slice(0, 1024), version: String(op.version), name: op.name ?? null, at: op.at, by: device });
        break;
      case 'rename':
        if (isCreator) await view.put('meta', { ...meta, name: String(op.name).slice(0, 80) });
        break;
      case 'remove':
      case 'leave': {
        const target = op.t === 'leave' ? device : op.device;
        if (op.t === 'remove' && (!isCreator || target === device)) break;
        const m = await get(view, 'm/' + target);
        if (!m || m.removed) break;
        await view.put('m/' + target, { ...m, removed: true, removedAt: op.at ?? 0 });
        const key = b4a.from(m.writer, 'hex');
        if (host.removeable(key)) await host.removeWriter(key);
        break;
      }
      case 'moved':
        if (isCreator) await view.put('moved', { key: op.key, sealed: op.sealed, at: op.at });
        break;
      case 'rekey':
        if (op.device === device) await view.put('k/' + device, { writer: op.writer, base: op.base });
        break;
    }
  }
}

export class Group {
  /**
   * @param {object} o
   * @param {import('corestore')} o.store  a namespace of the engine's store for this group
   * @param {Buffer|null} o.key            null to create
   * @param {Buffer} o.encryptionKey
   */
  constructor({ store, key, encryptionKey }) {
    this.store = store;
    this.encryptionKey = encryptionKey;
    this.base = new Autobase(store, key, { open: openView, apply, valueEncoding: 'json', encryptionKey, ackInterval: 1000 });
    this.blobs = null;
  }

  async ready() {
    await this.base.ready();
    const blobKey = crypto.hash([this.encryptionKey, b4a.from('hatch-files')]);
    const core = this.store.get({ name: 'files', encryption: { key: blobKey } });
    this.blobs = new Hyperblobs(core);
    await this.blobs.ready();
    this.blobKey = blobKey;
  }

  get key() { return this.base.key; }
  get id() { return hex(this.base.key); }
  get discoveryKey() { return this.base.discoveryKey; }
  get writerKey() { return this.base.local.key; }
  get writable() { return this.base.writable; }
  get view() { return this.base.view; }

  append(op) { return this.base.append(op); }
  async update() { await this.base.update(); }

  get(key) { return get(this.base.view, key); }

  async list(prefix) {
    const out = [];
    for await (const { key, value } of this.base.view.createReadStream({ gt: prefix, lt: prefix + '\xff' })) out.push({ key: key.slice(prefix.length), value });
    return out;
  }

  async members() {
    return (await this.list('m/')).map(({ key, value }) => ({ device: key, ...value }));
  }

  /** Opens another member's files core (read-only) by key. */
  remoteBlobs(coreKeyHex) {
    if (coreKeyHex === hex(this.blobs.core.key)) return this.blobs;
    const core = this.store.get({ key: b4a.from(coreKeyHex, 'hex'), encryption: { key: this.blobKey } });
    return new Hyperblobs(core);
  }

  async close() {
    await this.blobs?.close().catch(() => {});
    await this.base.close();
  }
}
