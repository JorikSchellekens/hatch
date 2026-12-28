// "Keep the person's place" (SPEC 6.2 Reloading): the build half. A Babel plugin
// over a finished bundle that gives the code stable names, so the host can put
// a new version under a screen that is already showing (packages/kit/src/keep.tsx):
//
//   - every component is made through $k.c(id, fn, ...): the host hands back the
//     same function object for the same id, so React updates the screen in place;
//   - every state, ref, memo and effect carries a key as one extra argument
//     (React ignores it): its name in the source, and a hash of its own code;
//   - top-level values, and statements that only call something, go through $k.k
//     and $k.x with a hash: what did not change is kept, not run again.
//
// A hash covers the code and everything in the bundle it refers to, without line
// numbers. Without a host that offers "@hatch/keep" (the smoke check, the bar's
// actions) the first lines of the bundle make $k do nothing.
import crypto from 'node:crypto';

const PRELUDE =
  'var $k; try { $k = require("@hatch/keep"); } catch (e) { $k = { c: (i, f) => f, w: (i, h, f, g) => g(f), k: (i, h, f) => f(), x: (h, f) => { f(); }, u: (k, f) => f() }; }';

/** React's own hooks the host runs from named slots. The number: where the key goes in the arguments. */
const KEYED = { useState: 1, useReducer: 3, useRef: 1, useMemo: 2, useCallback: 2, useEffect: 2, useLayoutEffect: 2 };
/** Hooks that take no place in React's list: they only read a context, or the host runs them from a slot too (keep.tsx). */
const FREE = new Set(['useContext', 'use', 'useDebugValue', 'useTheme', 'useHatchBarInset', 'useSafeAreaInsets', 'useHaptics', 'useSharedValue', 'useAudioPlayer', 'useVideoPlayer']);
const SLOT_HOOKS = { useSharedValue: 1, useAudioPlayer: 2, useVideoPlayer: 3 };
const WRAPPERS = new Set(['memo', 'forwardRef', 'createAnimatedComponent']);
const JSX = new Set(['jsxDEV', 'jsx', 'jsxs', 'createElement']);
const HOOK = /^use([A-Z]|$)/;
const COMPONENT = /^[A-Z]|(^|_)default\d*$/;

const sha = (s, n = 8) => BigInt('0x' + crypto.createHash('sha1').update(s).digest('hex').slice(0, 14)).toString(36).slice(0, n);

export function keepPlacePlugin({ types: t, template }) {
  return { name: 'hatch-keep-place', visitor: { Program: (program) => transform(program, t, template) } };
}

function transform(program, t, template) {
  const scope = program.scope;
  const top = new Map(); // name -> {name, path, fn, binding, refs:Set<name>, own}
  const isFn = (n) => t.isFunctionDeclaration(n) || t.isFunctionExpression(n) || t.isArrowFunctionExpression(n);
  /** `x.useState` in `(0, x.useState)(0)`, `React.useState(0)` or `useState(0)`: the called name. */
  const callee = (call) => {
    let c = call.callee;
    if (t.isSequenceExpression(c)) c = c.expressions[c.expressions.length - 1];
    if (t.isIdentifier(c)) return { name: c.name, root: c.name, bare: true };
    if (!t.isMemberExpression(c) || c.computed || !t.isIdentifier(c.property)) return null;
    let o = c.object;
    while (t.isMemberExpression(o)) o = o.object;
    return { name: c.property.name, root: t.isIdentifier(o) ? o.name : null, bare: false };
  };

  for (const path of program.get('body')) {
    if (path.isFunctionDeclaration()) top.set(path.node.id.name, { name: path.node.id.name, path, fn: path });
    else if (path.isVariableDeclaration()) {
      for (const d of path.get('declarations')) {
        if (!t.isIdentifier(d.node.id) || !d.node.init) continue;
        const init = d.get('init');
        top.set(d.node.id.name, { name: d.node.id.name, path: d, init, fn: isFn(init.node) ? init : null });
      }
    }
  }
  const requires = new Map(); // name -> the module it is
  for (const e of top.values()) {
    e.binding = scope.getBinding(e.name);
    e.mutable = (e.binding?.constantViolations.length ?? 0) > 0;
    if (e.init) {
      let n = e.init.node;
      if (t.isCallExpression(n) && t.isIdentifier(n.callee, { name: '__toESM' })) n = n.arguments[0];
      if (t.isCallExpression(n) && t.isIdentifier(n.callee, { name: 'require' }) && t.isStringLiteral(n.arguments[0])) requires.set(e.name, n.arguments[0].value);
    }
  }

  // ---- hashes --------------------------------------------------------------
  const isTop = (name) => top.has(name);
  const plain = (name) => name.replace(/\d+$/, ''); // esbuild numbers names that clash, in import order
  /** The code of a node as text: names, values and shape; no places in the file. `local(name)`: what to write for a name. */
  const print = (node, local) => {
    const out = [];
    const walk = (n) => {
      if (!n) return out.push('~');
      out.push(n.type);
      if (t.isIdentifier(n)) return out.push(local ? local(n.name) : isTop(n.name) ? plain(n.name) : n.name);
      if (n.value !== undefined && typeof n.value !== 'object') out.push(String(n.value));
      if (t.isTemplateElement(n)) out.push(n.value.raw);
      if (t.isRegExpLiteral(n)) out.push(n.pattern, n.flags);
      if (n.operator) out.push(n.operator);
      if (n.kind) out.push(n.kind);
      if (n.computed) out.push('[');
      const dev = t.isCallExpression(n) && callee(n)?.name === 'jsxDEV';
      for (const k of t.VISITOR_KEYS[n.type] ?? []) {
        let v = n[k];
        if (dev && k === 'arguments') v = v.slice(0, 3); // then static, the source's place and this
        if (Array.isArray(v)) {
          out.push('(');
          v.forEach(walk);
          out.push(')');
        } else walk(v);
      }
    };
    walk(node);
    return out.join('\x00');
  };
  for (const e of top.values()) {
    e.own = sha(print(e.fn && !e.init ? e.path.node : e.init.node), 11);
    e.refs = new Set();
  }
  const whole = sha([...top.values()].map((e) => e.own).join(), 11);
  for (const e of top.values()) {
    for (const r of e.binding?.referencePaths ?? []) {
      const owner = topOwner(r, program, t);
      if (owner && owner !== e.name) top.get(owner)?.refs.add(e.name);
    }
  }
  const deep = new Map();
  /** The code of a top-level name and all it refers to. A variable that is assigned again can hold anything: the whole bundle counts. */
  const deepOf = (name) => {
    if (deep.has(name)) return deep.get(name);
    const seen = new Set([name]);
    const stack = [name];
    const parts = [];
    while (stack.length) {
      const e = top.get(stack.pop());
      parts.push(plain(e.name) + e.own + (e.mutable ? whole : ''));
      for (const r of e.refs) if (!seen.has(r)) seen.add(r), stack.push(r);
    }
    const h = sha(parts.sort().join(), 8);
    deep.set(name, h);
    return h;
  };
  /** The same for code inside a component: what it refers to there counts too, except what a hook returned. */
  const hashOf = (path) => {
    const parts = [print(path.node)];
    const seen = new Set();
    const visit = (p) => {
      const each = (id) => {
        if (!id.isReferencedIdentifier() && !(id.isIdentifier() && t.isAssignmentExpression(id.parent))) return;
        const name = id.node.name;
        if (seen.has(name)) return;
        const b = id.scope.getBinding(name);
        if (!b) return;
        if (b.scope === scope) {
          seen.add(name);
          if (isTop(name)) parts.push(deepOf(name));
          return;
        }
        if (b.path === path || b.path.isDescendant(path)) return;
        seen.add(name);
        if (b.kind === 'param') return;
        const d = b.path;
        const init = d.isVariableDeclarator() ? d.get('init') : d;
        const called = init.isCallExpression() ? callee(init.node)?.name : null;
        if (called && HOOK.test(called)) return void parts.push(`hook ${called} ${name}`);
        if (init.node) {
          parts.push(print(init.node));
          visit(init);
        }
      };
      if (p.isIdentifier()) each(p);
      p.traverse({ Identifier: each });
    };
    visit(path);
    return sha(parts.sort().join('\x01'), 7);
  };

  // ---- which functions are components and custom hooks ------------------------
  const functions = []; // {id, fn, entry, kind:'c'|'u', items}
  const wrappedFirst = new Map(); // entry name -> {call, inner: fn path | component name}
  const has = (fnPath, test) => {
    let hit = false;
    fnPath.traverse({
      CallExpression(p) {
        const c = callee(p.node);
        if (c && test(c)) (hit = true), p.stop();
      },
    });
    return hit;
  };
  const draws = (f) => !f.node.async && !f.node.generator && has(f, (c) => JSX.has(c.name) || HOOK.test(c.name));
  const called = (e) => (e.binding?.referencePaths ?? []).some((r) => (r.parentPath.isCallExpression() || r.parentPath.isNewExpression()) && r.key === 'callee');
  for (const e of top.values()) {
    if (e.name.startsWith('__') || e.mutable) continue;
    if (e.fn && HOOK.test(e.name)) functions.push((e.unit = { id: e.name, fn: e.fn, kind: 'u' }));
    else if (e.fn && COMPONENT.test(e.name) && draws(e.fn) && !called(e)) functions.push((e.unit = { id: e.name, fn: e.fn, kind: 'c' }));
    else if (e.init?.isCallExpression() && WRAPPERS.has(callee(e.init.node)?.name)) {
      const first = e.init.get('arguments')[0];
      if (first && isFn(first.node) && draws(first)) {
        const unit = { id: `${e.name}~`, fn: first, kind: 'c' };
        functions.push(unit);
        wrappedFirst.set(e.name, { call: e.init, unit });
      } else if (first?.isIdentifier() && isTop(first.node.name)) wrappedFirst.set(e.name, { call: e.init, unit: null });
    }
  }
  const unitOfFn = new Map(functions.map((u) => [u.fn.node, u]));

  // ---- the hooks of each ------------------------------------------------------
  const fromReact = (root) => root && /^react$/.test(requires.get(root) ?? '');
  const hooksInside = new Map();
  const runsHooks = (name, seen = new Set()) => {
    // A plain function that calls hooks (called directly by a component).
    if (hooksInside.has(name)) return hooksInside.get(name);
    if (seen.has(name)) return false;
    seen.add(name);
    const e = top.get(name);
    const r = !!e?.fn && has(e.fn, (c) => HOOK.test(c.name) || (c.bare && isTop(c.name) && runsHooks(c.name, seen)));
    hooksInside.set(name, r);
    return r;
  };
  for (const u of functions) {
    u.items = [];
    u.raw = false;
    const names = new Map();
    const unique = (n) => {
      const k = names.get(n) ?? 0;
      names.set(n, k + 1);
      return k ? `${n}#${k}` : n;
    };
    u.fn.traverse({
      CallExpression(p) {
        const c = callee(p.node);
        if (!c) return;
        const hook = HOOK.test(c.name);
        if (!hook && !(c.bare && isTop(c.name) && !unitOfFn.has(top.get(c.name).fn?.node) && runsHooks(c.name))) return;
        if (p.getFunctionParent().node !== u.fn.node) return;
        if (p.findParent((x) => x === u.fn || x.isLoop()) !== u.fn || p.node.arguments.some((a) => t.isSpreadElement(a))) u.raw = true;
        const d = p.parentPath.isVariableDeclarator() ? p.parentPath : null;
        const bound = d ? boundNames(d.node.id, t) : [];
        u.items.push({ path: p, name: c.name, root: c.root, bare: c.bare, hook, bound, declarator: d, unique });
      },
    });
  }
  const unitNamed = (name) => {
    const u = top.get(name)?.unit;
    return u?.kind === 'u' ? u : null;
  };
  /** Does this code run an app hook with keys, at a place the counts below cannot see (through an object, a factory, itself)? */
  const runsKeyed = (name) => {
    const seen = new Set([name]);
    for (const n of seen) {
      if (top.get(n)?.unit?.kind === 'u') return true;
      for (const r of top.get(n)?.refs ?? []) seen.add(r);
    }
    return false;
  };
  /** What a component needs from the host: the hooks that stay React's own (in order), and how many of each kind of slot. */
  const flatten = (u, prefix, out, stack) => {
    if (u.raw) return void (out.raw = true);
    for (const it of u.items) {
      const own = it.bare ? unitNamed(it.name) : null;
      if (own) {
        if (own.raw || stack.includes(own)) out.raw = true;
        else flatten(own, `${prefix}${it.key}/`, out, [...stack, own]);
      } else if (it.keyed && it.name === 'useState' || it.keyed && it.name === 'useReducer') out.s.push(prefix + it.keyName);
      else if (it.keyed && it.name === 'useEffect') out.e++;
      else if (it.keyed && it.name === 'useLayoutEffect') out.l++;
      else if (it.keyed) out.cells = true;
      else if (it.root && isTop(it.root) && !requires.has(it.root)) {
        if (runsKeyed(it.root)) out.raw = true;
        out.real.push(`${it.name} ${deepOf(it.root)}`);
      } else if (!FREE.has(it.name) || SLOT_HOOKS[it.name]) out.real.push(it.name);
    }
  };

  // Names and hashes first (the code is still as written), then the edits.
  const edits = [];
  for (const u of functions) {
    if (u.raw) continue;
    for (const it of u.items) {
      const args = it.path.get('arguments');
      if (it.hook && it.bare && unitNamed(it.name)) {
        it.key = it.unique(it.bound.join(',') || it.name);
        edits.push(() => it.path.replaceWith(template.expression.ast`$k.u(${t.stringLiteral(it.key)}, () => ${t.cloneNode(it.path.node)})`));
        continue;
      }
      const at = fromReact(it.root) ? KEYED[it.name] : SLOT_HOOKS[it.name] && requires.has(it.root) ? SLOT_HOOKS[it.name] : undefined;
      if (at === undefined || args.length > at) continue;
      it.keyed = true;
      let key;
      if (it.name === 'useEffect' || it.name === 'useLayoutEffect') key = it.unique(args[0] ? hashOf(args[0]) : 'none');
      else {
        // `const [name, setName]`: the name in the source is the key. Nothing named: its kind and order.
        it.keyName = it.unique(it.bound[0] ?? `~${it.name}`);
        const code = it.name === 'useReducer' ? args[1] : args[0];
        key = `${it.keyName}|${code ? hashOf(code) : '0'}`;
        if (it.name === 'useState' && it.bound[0]) key += `|${usesOf(it, u)}`;
      }
      edits.push(() => {
        const a = it.path.node.arguments;
        while (a.length < at) a.push(t.unaryExpression('void', t.numericLiteral(0)));
        a.push(t.stringLiteral(`$${key}`));
      });
    }
  }
  /** Where a state's value is used, with the component's own names blanked: the same after a rename, different for another state. */
  function usesOf(it, u) {
    const b = it.path.scope.getBinding(it.bound[0]);
    const out = new Set();
    for (const r of b?.referencePaths ?? []) {
      const ctx = r.findParent((p) => p.isCallExpression() || p.isStatement() || p.isVariableDeclarator());
      if (!ctx || ctx.isBlock()) continue;
      out.add(sha(print(ctx.node, (n) => (n === it.bound[0] ? '=' : r.scope.getBinding(n)?.scope === scope ? plain(n) : r.scope.hasBinding(n) ? '_' : n)), 4));
    }
    return [...out].sort().slice(0, 8).join('.');
  }

  const units = functions.filter((u) => u.kind === 'c');
  for (const u of units) {
    const out = { real: [], s: [], e: 0, l: 0, cells: false, raw: false };
    flatten(u, '', out, [u]);
    // "!": its hooks cannot be told apart by name (one in a loop): they stay React's own, and any change of its code builds it new.
    if (out.raw) u.args = [`!${deepOf(u.id.replace(/~$/, ''))}`, 0, 0, 0, ''];
    else u.args = [out.real.length ? sha(out.real.join('\x00'), 8) : '', out.s.length, out.e, out.l, out.s.join(' ') || (out.cells ? '-' : '')];
  }
  // Values and statements, hashed before anything is edited.
  const values = [];
  for (const e of top.values()) {
    if (!e.init || e.fn || e.unit || wrappedFirst.has(e.name) || e.name.startsWith('__') || /_exports\d*$/.test(e.name) || requires.has(e.name)) continue;
    const n = e.init.node;
    if (!e.mutable && (t.isLiteral(n) && !t.isTemplateLiteral(n) || t.isIdentifier(n) || t.isMemberExpression(n) || t.isUnaryExpression(n) || t.isBinaryExpression(n))) continue;
    values.push({ e, hash: e.mutable ? `m${e.own.slice(0, 7)}` : deepOf(e.name) });
  }
  const statements = [];
  for (const p of program.get('body')) {
    if (!p.isExpressionStatement() || !p.get('expression').isCallExpression()) continue;
    const c = callee(p.node.expression);
    if (!c || /^(__|init_|require)/.test(c.name) || /^(__|init_|require)/.test(c.root ?? '')) continue;
    statements.push({ p, hash: hashOf(p.get('expression')) });
  }
  const wraps = [...wrappedFirst].map(([name, w]) => {
    const args = w.call.node.arguments;
    const rest = t.cloneNode(w.call.node);
    rest.arguments = [t.identifier('f'), ...args.slice(1)];
    return { name, w, hash: sha(print(rest) + (args.length > 1 ? deepOf(name) : ''), 7) };
  });

  for (const f of edits.reverse()) f();
  const str = (s) => t.stringLiteral(s);
  const make = (u, node) => t.callExpression(t.memberExpression(t.identifier('$k'), t.identifier('c')), [str(u.id), node, str(u.args[0]), ...u.args.slice(1, 4).map((n) => t.numericLiteral(n)), str(u.args[4])]);
  const head = [];
  const seen = new Map();
  for (const { p, hash } of statements) {
    const n = seen.get(hash) ?? 0;
    seen.set(hash, n + 1);
    p.replaceWith(template.statement.ast`$k.x(${str(n ? `${hash}#${n}` : hash)}, () => { ${t.cloneNode(p.node)} });`);
    p.skip();
  }
  for (const { name, w, hash } of wraps) {
    const first = w.call.node.arguments[0];
    const inner = w.unit ? make(w.unit, first) : first;
    const rest = t.cloneNode(w.call.node, false);
    rest.arguments = [t.identifier('$f'), ...w.call.node.arguments.slice(1)];
    w.call.replaceWith(t.callExpression(t.memberExpression(t.identifier('$k'), t.identifier('w')), [str(name), str(hash), inner, t.arrowFunctionExpression([t.identifier('$f')], rest)]));
  }
  for (const u of units) {
    const e = top.get(u.id);
    if (!e) continue; // inside a wrapper, done above
    if (e.init) e.path.node.init = make(u, e.path.node.init);
    else {
      // Function declarations are usable before their line: so is this name, from the top.
      const node = e.path.node;
      node.id = t.identifier(`${e.name}$`);
      head.push(t.variableDeclaration('var', [t.variableDeclarator(t.identifier(e.name), make(u, t.identifier(`${e.name}$`)))]));
    }
  }
  for (const { e, hash } of values) {
    const args = [str(e.name), str(hash), t.arrowFunctionExpression([], e.path.node.init)];
    if (e.mutable) args.push(t.arrowFunctionExpression([], t.identifier(e.name)));
    e.path.node.init = t.callExpression(t.memberExpression(t.identifier('$k'), t.identifier('k')), args);
  }
  program.node.body.unshift(...template.statements.ast(PRELUDE), ...head);
  scope.crawl(); // for the block-scoping pass that follows
}

/** The names a pattern binds, in order: [name, setName]. */
function boundNames(id, t) {
  return Object.keys(t.getBindingIdentifiers(id));
}

/** The top-level name whose declaration a path is inside, or null (a statement). */
function topOwner(path, program, t) {
  let p = path;
  while (p && p.parentPath !== program) {
    if (p.isVariableDeclarator() && p.parentPath.parentPath === program) return t.isIdentifier(p.node.id) ? p.node.id.name : null;
    p = p.parentPath;
  }
  return p?.isFunctionDeclaration() ? p.node.id.name : null;
}
