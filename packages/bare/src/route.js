// Who may call what on the data engine. Every frame is {id, m, a, as?, ns?}.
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
  'info', 'list', 'create', 'invite', 'peek', 'join', 'leave', 'remove', 'rename', 'bind', 'setApp', 'appInfo',
  'devices', 'deviceInvite', 'joinDevice', 'removeDevice',
  'setMe', 'suspend', 'resume', 'importReport',
  'shareApp', 'shareList', 'shareStop', 'sharePeek', 'shareFetch', 'shareFollow', 'shareFollowGet', 'shareFollowSet', 'shareFollowList', 'shareUnfollow',
]);
const DATA = new Set(['put', 'update', 'del', 'write', 'get', 'records', 'totals', 'filePut']);
const GROUP = new Set(['info', 'invite', 'leave', 'remove', 'rename']);

const err = (code, message) => Object.assign(new Error(message), { code });

export async function route(engine, msg) {
  const a = Array.isArray(msg.a) ? msg.a : [];
  if (msg.as == null) {
    if (!HATCH.has(msg.m)) throw err('BAD_CALL', `Unknown call ${msg.m}`);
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
