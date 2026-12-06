// Fails if UI-thread code calls a plain JS function from this repo.
//
// Such a call kills the whole app on the phone: "[Worklets] Tried to
// synchronously call a Remote Function" (pieces.tsx ease(), 2026-12-06).
//
// UI-thread code here means: functions with a 'worklet' directive, the first
// argument of useAnimatedStyle / useAnimatedProps / useDerivedValue /
// useAnimatedReaction / useFrameCallback / usePathValue /
// useAnimatedScrollHandler, withTiming / withSpring / withDecay completion
// callbacks, and gesture callbacks (on* props of use*Gesture({...}) and
// .onX(...) on a Gesture.* chain) unless runOnJS is true.
//
// A call is flagged only when the callee is a bare identifier that the
// TypeScript checker resolves to a declaration in this repo (not in
// node_modules) that is:
//   - a function (declaration, arrow or function expression) without a
//     'worklet' directive, including one wrapped in useCallback/useMemo;
//   - a React state setter (second element of `const [x, setX] = useState()`).
// Member calls (obj.fn()), parameters and anything unresolved are not checked,
// so this misses some cases but should not report false positives. Calls
// inside scheduleOnRN(fn, ...) / runOnJS(fn)(...) pass fn without calling it,
// so they are not flagged.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const ROOTS = ['app/src', 'packages/kit/src', 'apps-default', 'examples'];
const files = [];
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) files.push(path.resolve(p));
  }
}
for (const r of ROOTS) walk(r);

const program = ts.createProgram(files, {
  jsx: ts.JsxEmit.ReactJSX,
  allowJs: false,
  noEmit: true,
  skipLibCheck: true,
  noResolve: false,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
});
const checker = program.getTypeChecker();

const AUTO_FIRST_ARG = new Set(['useAnimatedStyle', 'useAnimatedProps', 'useDerivedValue', 'useFrameCallback', 'usePathValue', 'useAnimatedScrollHandler']);
const ANIM_WITH_CB = new Set(['withTiming', 'withSpring', 'withDecay']);
const GESTURE_CBS = /^on(Begin|Start|Update|Change|End|Finalize|Activate|Deactivate|Touches[A-Za-z]+)$/;
const isFn = (n) => n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n));

function hasWorkletDirective(fn) {
  const body = fn.body;
  if (!body || !ts.isBlock(body)) return false;
  const first = body.statements[0];
  return !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === 'worklet';
}

function calleeName(call) {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return null;
}

// Collect UI-thread function nodes.
const roots = new Set();
function chainHas(expr, pred) {
  let e = expr;
  while (e) {
    if (pred(e)) return true;
    if (ts.isCallExpression(e)) e = e.expression;
    else if (ts.isPropertyAccessExpression(e)) e = e.expression;
    else return false;
  }
  return false;
}
function collect(sf) {
  const visit = (n) => {
    if (isFn(n) && hasWorkletDirective(n)) roots.add(n);
    if (ts.isCallExpression(n)) {
      const name = calleeName(n);
      const args = n.arguments;
      if (name && AUTO_FIRST_ARG.has(name) && isFn(args[0])) roots.add(args[0]);
      if (name === 'useAnimatedReaction') for (const a of args.slice(0, 2)) if (isFn(a)) roots.add(a);
      if (name && ANIM_WITH_CB.has(name) && isFn(args[2])) roots.add(args[2]);
      if (name && /^use[A-Z]\w*Gesture$/.test(name) && args[0] && ts.isObjectLiteralExpression(args[0])) {
        const props = args[0].properties;
        const js = props.some((p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'runOnJS' && p.initializer.kind === ts.SyntaxKind.TrueKeyword);
        if (!js)
          for (const p of props) {
            if (ts.isPropertyAssignment(p) && GESTURE_CBS.test(p.name.getText(sf)) && isFn(p.initializer)) roots.add(p.initializer);
            if (ts.isMethodDeclaration(p) && GESTURE_CBS.test(p.name.getText(sf))) roots.add(p);
          }
      }
      if (name && GESTURE_CBS.test(name) && ts.isPropertyAccessExpression(n.expression) && isFn(args[0])) {
        const onGesture = chainHas(n.expression, (e) => ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'Gesture');
        if (onGesture) {
          // .runOnJS(true) anywhere in the whole chain (before or after) moves the callbacks to JS.
          let top = n;
          while (top.parent && (ts.isPropertyAccessExpression(top.parent) || (ts.isCallExpression(top.parent) && top.parent.expression === top))) top = top.parent;
          const js = /\.runOnJS\(\s*true\s*\)/.test(top.getText(sf));
          if (!js) roots.add(args[0]);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

const inRepo = (sf) => !sf.isDeclarationFile && !sf.fileName.includes('/node_modules/');

function resolveDecl(id) {
  let sym = checker.getSymbolAtLocation(id);
  if (!sym) return null;
  if (sym.flags & ts.SymbolFlags.Alias) {
    try {
      sym = checker.getAliasedSymbol(sym);
    } catch {
      return null;
    }
  }
  const d = sym.valueDeclaration ?? sym.declarations?.[0];
  if (!d || !inRepo(d.getSourceFile())) return null;
  return d;
}

function problem(decl) {
  if (ts.isFunctionDeclaration(decl)) return hasWorkletDirective(decl) ? null : 'plain function';
  if (ts.isVariableDeclaration(decl) && decl.initializer) {
    const init = decl.initializer;
    if (isFn(init)) return hasWorkletDirective(init) || roots.has(init) ? null : 'plain function';
    if (ts.isCallExpression(init) && ['useCallback', 'useMemo'].includes(calleeName(init) ?? '')) return 'useCallback/useMemo function (JS only)';
    return null;
  }
  if (ts.isBindingElement(decl) && ts.isArrayBindingPattern(decl.parent)) {
    const vd = decl.parent.parent;
    const idx = decl.parent.elements.indexOf(decl);
    if (idx === 1 && ts.isVariableDeclaration(vd) && vd.initializer && ts.isCallExpression(vd.initializer) && ['useState', 'useReducer'].includes(calleeName(vd.initializer) ?? ''))
      return 'React state setter';
  }
  return null;
}

for (const sf of program.getSourceFiles()) if (inRepo(sf) && files.includes(path.resolve(sf.fileName))) collect(sf);

const found = [];
for (const root of roots) {
  const sf = root.getSourceFile();
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const d = resolveDecl(n.expression);
      const why = d && problem(d);
      if (why) {
        const { line, character } = sf.getLineAndCharacterOfPosition(n.getStart(sf));
        found.push(`${path.relative(process.cwd(), sf.fileName)}:${line + 1}:${character + 1} UI-thread code calls ${n.expression.text}() (${why}); mark it 'worklet' or use scheduleOnRN`);
      }
    }
    ts.forEachChild(n, visit);
  };
  if (root.body) visit(root.body);
}

const uniq = [...new Set(found)];
if (uniq.length) {
  for (const f of uniq) console.error(f);
  process.exit(1);
}
console.log(`worklets ok: ${roots.size} UI-thread functions in ${files.length} files`);
