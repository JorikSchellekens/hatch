// Who may call what on the data engine. Every frame is {id, m, a, as?, ns?, file?}.
//
// Hatch itself calls without `as`: everything, including joining a group from
// an invite link, the owner's devices and share links.
//
// An app's call carries `as: <appId>`, set natively from its React instance
// (for an app from someone else, always its own id). It then reaches:
//   - its own namespace in the personal scope (or `ns`, another app's
//     namespace, which native sets only after the owner allowed it);
//   - only groups that belong to it.
const HATCH = new Set([
  'put', 'update', 'del', 'write', 'get', 'records', 'totals', 'catalog', 'filePut', 'fileGet',
  'info', 'list', 'create', 'invite', 'invites', 'uninvite', 'setRole', 'linkPeek', 'join', 'leave', 'remove', 'rename', 'bind', 'setApp', 'appInfo',
  'devices', 'deviceInvite', 'joinDevice', 'removeDevice',
  'exportData', 'waitingGroups', 'startGroupAgain', 'forget',
  'setMe', 'suspend', 'resume', 'network', 'catchUp', 'joins', 'forgetJoin', 'getServer', 'setServer', 'report', 'importReport',
  'shareApp', 'shareList', 'shareStop', 'shareFetch', 'shareFollow', 'shareFollowGet', 'shareFollowSet', 'shareFollowList', 'shareUnfollow',
]);
const DATA = new Set(['put', 'update', 'del', 'write', 'get', 'records', 'totals', 'filePut']);
const GROUP = new Set(['info', 'invite', 'invites', 'uninvite', 'setRole', 'leave', 'remove', 'rename']);

/** Calls that need nothing but this phone's own data, which is open first (engine.js start). */
const OWN = new Set(['catalog', 'devices', 'deviceInvite', 'setMe', 'importReport', 'suspend', 'resume', 'network', 'getServer', 'report', 'joins']);

/** The groups open after the owner's own data: a call waits for the one it is about, or for all. */
function opened(engine, m, a) {
  if (OWN.has(m)) return undefined;
  if (DATA.has(m)) return a[0]?.scope == null || a[0].scope === 'personal' ? undefined : engine.until(a[0].scope);
  if (m === 'fileGet') return engine.until(a[0]?.ref?.scope ?? 'none');
  if ((GROUP.has(m) || m === 'bind' || m === 'appInfo') && typeof a[0] === 'string') return engine.until(a[0]);
  return engine.until();
}

/** Calls that read or change only what is on this phone: they never wake the network. */
const QUIET = new Set([
  'get', 'records', 'totals', 'catalog', 'info', 'list', 'linkPeek', 'invites', 'appInfo', 'devices', 'setMe', 'bind', 'importReport', 'suspend', 'resume', 'network', 'catchUp', 'joins', 'forgetJoin', 'getServer', 'setServer', 'report',
  'shareList', 'shareFollowSet', 'shareFollowList', 'shareUnfollow',
  'exportData', 'waitingGroups', 'startGroupAgain', 'forget',
]);
/** Writes: the network wakes for a while after one, when someone else is in the scope. */
const WRITES = new Set(['put', 'update', 'del', 'write', 'filePut', 'rename', 'setApp', 'setRole', 'uninvite']);

const err = (code, message) => Object.assign(new Error(message), { code });

export async function route(engine, msg) {
  const a = Array.isArray(msg.a) ? msg.a : [];
  await opened(engine, msg.m, a);
  if (QUIET.has(msg.m)) return run(engine, msg, a);
  if (!WRITES.has(msg.m)) return engine.net.hold(() => run(engine, msg, a));
  const r = await run(engine, msg, a);
  const scope = (typeof a[0] === 'string' ? a[0] : a[0]?.scope) ?? 'personal';
  if (!engine.net.front && (await engine.hasOthers(scope).catch(() => true))) void engine.net.touch(() => engine.delivered(scope));
  return r;
}

async function run(engine, msg, a) {
  // `file`: the bytes of a filePut, which Hatch took from the app and wrote down natively.
  const file = msg.m === 'filePut' && typeof msg.file === 'string' ? msg.file : null;
  if (msg.as == null) {
    if (!HATCH.has(msg.m)) throw err('BAD_CALL', `Unknown call ${msg.m}`);
    if (file) return engine.filePut({ ...a[0], path: file });
    return engine[msg.m](...a);
  }
  const app = msg.as;
  const own = async (scope) => {
    if (scope == null || scope === 'personal') return;
    const info = await engine.info(scope);
    if (info.appId !== app) throw err('NOT_ALLOWED', 'That group belongs to another app');
  };
  if (DATA.has(msg.m)) {
    const o = { ...(a[0] ?? {}) };
    await own(o.scope);
    o.ns = msg.ns ?? app;
    if (msg.m === 'filePut' && o.path) throw err('NOT_ALLOWED', 'Apps add files as bytes');
    if (file) o.path = file;
    return engine[msg.m](o);
  }
  switch (msg.m) {
    case 'fileGet': {
      const o = { ...(a[0] ?? {}) };
      const rec = engine.index.find((r) => r.key === o.ref?.scope);
      if (rec?.kind === 'group' && rec.appId !== app) throw err('NOT_ALLOWED', 'That file is from another app');
      o.ns = msg.ns ?? app;
      return engine.fileGet(o);
    }
    case 'catalog':
      return engine.catalog({ ns: msg.ns ?? app });
    case 'create':
      return engine.create({ ...(a[0] ?? {}), appId: app });
    case 'list':
      return engine.list({ appId: app });
    case 'join':
      return engine.join(a[0], { ...(a[1] ?? {}), appId: app });
    default:
      if (!GROUP.has(msg.m)) throw err('NOT_ALLOWED', `Apps cannot call ${msg.m}`);
      await own(a[0]);
      return engine[msg.m](...a);
  }
}
