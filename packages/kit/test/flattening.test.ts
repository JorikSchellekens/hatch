// A plain <View> that only lays things out is not a real Android view ("flattened"); React Native makes it one
// when it needs to be (touch handlers, opacity, accessible...). A View that needs it in some states only moves
// its children to another Android parent each time it changes. Two such moves in one batch lost the Hatch bar's
// view (app/plugins/withMountOrder.js keeps the order of a batch; this keeps our own trees still).
// Finds a <View> with children where one of those props depends on a condition and nothing else makes it a real
// view for good. Not found: a condition hidden in a variable, or two Views of one place that differ.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.join(import.meta.dir, '../../..');
/** Styles from ViewShadowNode.cpp's formsStackingContext, with their resting value. */
const STYLES = ['opacity', 'transform', 'zIndex', 'overflow', 'elevation', 'display', 'filter'];
const PROPS = /^(accessible|nativeID|importantForAccessibility|accessibilityElementsHidden|accessibilityViewIsModal|on(Touch|Start|Move|Responder|Pointer|Click)\w*)$/;

function open(e: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(e) || ts.isAsExpression(e) ? open(e.expression) : e;
}
/** `a ? b : c`, `a && b`, `a || b`, `a ?? b`. */
const depends = (e: ts.Expression) => {
  const x = open(e);
  return ts.isConditionalExpression(x) || (ts.isBinaryExpression(x) && ['&&', '||', '??'].includes(x.operatorToken.getText()));
};
const styleNames = (e: ts.Node): string[] => {
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isPropertyAssignment(n) && STYLES.includes(n.name.getText())) out.push(n.name.getText());
    ts.forEachChild(n, visit);
  };
  visit(e);
  return out;
};

function unstableViews(code: string): { line: number; why: string[] }[] {
  const file = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const found: { line: number; why: string[] }[] = [];
  const look = (el: ts.JsxElement) => {
    const why: string[] = [];
    let always = false;
    for (const a of el.openingElement.attributes.properties) {
      if (ts.isJsxSpreadAttribute(a)) {
        if (depends(a.expression)) why.push(a.getText());
        else if (/panHandlers/.test(a.getText())) always = true;
        continue;
      }
      const name = a.name.getText();
      const value = a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined;
      const changes = !!value && depends(value);
      if (name === 'collapsable') always = true;
      else if (PROPS.test(name)) changes ? why.push(name) : (always = true);
      else if (name === 'pointerEvents') {
        const text = (value ?? a.initializer)?.getText() ?? '';
        if (!/['"](none|box-only)['"]/.test(text)) continue;
        changes ? why.push(name) : (always = true);
      } else if (name === 'style' && value) {
        const v = open(value);
        for (const part of ts.isArrayLiteralExpression(v) ? v.elements : [v]) {
          if (depends(part)) why.push(...styleNames(part));
          else if (ts.isObjectLiteralExpression(part))
            for (const p of part.properties)
              if (ts.isPropertyAssignment(p) && STYLES.includes(p.name.getText())) depends(p.initializer) ? why.push(p.name.getText()) : (always = true);
        }
      }
    }
    if (why.length && !always) found.push({ line: file.getLineAndCharacterOfPosition(el.getStart()).line + 1, why });
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxElement(n) && n.openingElement.tagName.getText() === 'View') look(n);
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

test('finds the bar\'s dock as it was', () => {
  const dock = (extra: string) => `<View ${extra} pointerEvents="box-none" style={[s.dock, { bottom }]} {...(kind === 'idle' ? {} : swipe.panHandlers)}><A /></View>`;
  expect(unstableViews(dock(''))).toHaveLength(1);
  expect(unstableViews(dock('collapsable={false}'))).toEqual([]);
  expect(unstableViews('<View style={{ opacity: dim ? 0.5 : 1 }}><A /></View>')).toHaveLength(1);
  expect(unstableViews("<View pointerEvents={off ? 'none' : 'auto'}><A /></View>")).toHaveLength(1);
});

test('leaves alone what never moves children', () => {
  for (const ok of [
    '<View style={{ opacity: dim ? 0.5 : 1 }} />', // no children
    '<View style={{ backgroundColor: on ? a : b, borderTopWidth: i ? 1 : 0 }}><A /></View>', // its children have the same parent either way
    '<View style={[s.row, wide ? { width: 3 } : undefined]}><A /></View>',
    '<View {...pan.panHandlers} style={{ opacity: dim ? 0.5 : 1 }}><A /></View>',
    '<Animated.View style={{ opacity: dim ? 0.5 : 1 }}><A /></Animated.View>', // Reanimated sets collapsable={false}
  ])
    expect({ ok, found: unstableViews(ok) }).toEqual({ ok, found: [] });
});

test('no View of ours is a real Android view in some states only', () => {
  const found: string[] = [];
  for (const dir of ['app/src', 'packages/kit/src', 'apps-default', 'examples'])
    for (const f of fs.readdirSync(path.join(ROOT, dir), { recursive: true }) as string[]) {
      if (!f.endsWith('.tsx') || f.includes('node_modules')) continue;
      for (const v of unstableViews(fs.readFileSync(path.join(ROOT, dir, f), 'utf8'))) found.push(`${dir}/${f}:${v.line} ${v.why.join(', ')}: add collapsable={false}`);
    }
  expect(found).toEqual([]);
});

test('React Native keeps the order of view changes, on the version that needs it', () => {
  const { keepMountOrder } = require('../../../app/plugins/withMountOrder.js');
  const app = '  override fun onCreate() {\n    super.onCreate()\n    loadReactNative(this)\n    ApplicationLifecycleDispatcher.onApplicationCreate(this)\n  }\n';
  const once = keepMountOrder(app);
  expect(once).toMatch(/loadReactNative\(this\)[\s\S]*disableMountItemReorderingAndroid\(\): Boolean = true[\s\S]*onApplicationCreate/);
  expect(keepMountOrder(once)).toBe(once);
  expect(() => keepMountOrder('class MainApplication')).toThrow();
  expect(fs.readFileSync(path.join(ROOT, 'app/app.config.js'), 'utf8')).toContain("'./plugins/withMountOrder'");
  // When this fails after an update of React Native, the switch is gone: see whether the bug is too.
  const flags = path.join(ROOT, 'node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/internal/featureflags/ReactNativeFeatureFlagsDefaults.kt');
  expect(fs.readFileSync(flags, 'utf8')).toContain('fun disableMountItemReorderingAndroid()');
});
