#!/usr/bin/env node
// A stand-in for the claude CLI, for hatchd tests on the Mac without spending
// real turns. It speaks the same stream-json protocol hatchd uses and edits
// files in its working directory. Markers in the prompt pick the behaviour:
//   BREAK_BUNDLE  writes index.tsx with a syntax error
//   BREAK_RENDER  writes an index.tsx that builds (the harness reports a render error)
//   BREAK_ALWAYS  like BREAK_RENDER, and every fix round breaks it again
//   BREAK_TWICE   like BREAK_RENDER, the first fix round breaks it again, the second fixes it
//   BREAK_TYPES   writes an index.tsx with a type error (it builds and renders)
//   TYPES_ALWAYS  like BREAK_TYPES, and every fix round leaves the type error
//   BREAK_WORKLET writes an index.tsx whose worklet calls a plain function
//   SLOW          waits 3 s before answering (for cancel tests)
//   TAP_CRASH     writes an index.tsx that builds and renders; the harness's fake
//                 test run reports an error after its first tap
// An overnight prompt ("overnight improvement pass") is saved to
// .hatch/last-overnight-prompt.txt and makes a "Bigger add button" change that
// ends with a SUMMARY line; if the test run in the prompt crashed, the first
// attempt still crashes (so a fix round runs).
// A fix prompt ("checks failed" / "crashed") writes a working index.tsx.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const args = process.argv.slice(2);
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');

if (args[0] === 'auth' && args[1] === 'status') {
  out({ loggedIn: true, authMethod: 'claude.ai' });
  process.exit(0);
}

// One-shot structured calls (classification, theme).
if (args.includes('--json-schema')) {
  const prompt = args[args.length - 1];
  let structured;
  if (/overrides/.test(prompt)) {
    const current = JSON.parse(/\n(\{.*\})\n/.exec(prompt)?.[1] || '{}');
    structured = { ...current };
    const said = /The person said: "(.*)"/.exec(prompt)?.[1] || '';
    if (/rounder/.test(said)) structured.roundness = 1.5;
    if (/dark/.test(said)) structured.mode = 'dark';
    if (/green/.test(said)) structured.seed = '#2e8b57';
    if (/wild bogus/.test(said)) Object.assign(structured, { roundness: 9, colorfulness: 'neon', evil: 1 });
  } else {
    structured = { target: /home/.test(prompt) ? 'home' : 'new', name: 'Thing' };
  }
  out({ type: 'result', is_error: false, result: '', structured_output: structured });
  process.exit(0);
}

const sid = args[args.indexOf('--session-id') + 1] || args[args.indexOf('--resume') + 1];
let n = 0;
let breakAgain = false;
let breaksLeft = 0;
let typesAgain = false;
let fixes = 0;
const fixPrompts = [];

const good = (label) =>
  `import { Screen, Text } from '@hatch/kit';\nexport default function App() {\n  return <Screen><Text>${label}</Text></Screen>;\n}\n`;
const renderBreak = `export default function App() {\n  throw new Error('BREAK_RENDER boom');\n}\n`;
const typeBreak = `import { Screen, Text } from '@hatch/kit';\nexport default function App() {\n  const n: number = 'not a number';\n  return <Screen><Text>{n}</Text></Screen>;\n}\n`;
const workletBreak = `import { Screen } from '@hatch/kit';\nimport Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';\nfunction ease(t: number) {\n  return t * t;\n}\nexport default function App() {\n  const v = useSharedValue(0);\n  const st = useAnimatedStyle(() => ({ opacity: ease(v.value) }));\n  return <Screen><Animated.View style={st} /></Screen>;\n}\n`;
const bundleBreak = `export default function App() {\n  return (<View>;\n}\n`;

function tool(name, input) {
  const id = `toolu_${++n}`;
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
  return id;
}
function result(id) {
  out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
}
function write(file, text) {
  const id = tool('Write', { file_path: path.join(process.cwd(), file), content: text });
  fs.writeFileSync(file, text);
  result(id);
}

out({ type: 'system', subtype: 'init', session_id: sid });

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const text = String(msg.message?.content || '');
  // FAKE_PROMPTS: the harness reads what Claude was told (hatch.data context).
  if (process.env.FAKE_PROMPTS) fs.appendFileSync(process.env.FAKE_PROMPTS, JSON.stringify({ cwd: path.basename(process.cwd()), text }) + '\n');
  if (/SLOW/.test(text)) await new Promise((r) => setTimeout(r, 3000));
  result(tool('Read', { file_path: path.join(process.cwd(), 'NOTES.md') }));
  const isFix = /checks failed|crashed/.test(text);
  if (!isFix) {
    breakAgain = false;
    typesAgain = false;
    breaksLeft = 0;
  }
  if (isFix) fixPrompts.push(text);
  const overnight = /overnight improvement pass/.test(text);
  if (overnight) {
    fs.writeFileSync('.hatch/last-overnight-prompt.txt', text);
    write('index.tsx', good(/TAP_CRASH boom/.test(text) ? 'Bigger add button TAP_CRASH boom' : 'Bigger add button'));
  } else if (/Make a new Hatch mini-app/.test(text)) {
    const m = JSON.parse(fs.readFileSync('app.json', 'utf8'));
    write('app.json', JSON.stringify({ ...m, icon: 'star', color: '#3F6FD8' }, null, 2));
    write('index.tsx', good('v1'));
  } else if (isFix) {
    if (typesAgain) write('index.tsx', typeBreak);
    else if (breakAgain || breaksLeft-- > 0) write('index.tsx', renderBreak);
    else write('index.tsx', good(`fixed ${++fixes}`));
    // What the fix prompt said, for the harness to check.
    fs.writeFileSync('.hatch/last-fix-prompt.txt', text);
  } else if (/TYPES_ALWAYS|BREAK_TYPES/.test(text)) {
    typesAgain = /TYPES_ALWAYS/.test(text);
    write('index.tsx', typeBreak);
  } else if (/BREAK_WORKLET/.test(text)) {
    write('index.tsx', workletBreak);
  } else if (/BREAK_TWICE/.test(text)) {
    breaksLeft = 1;
    write('index.tsx', renderBreak);
  } else if (/BREAK_BUNDLE/.test(text)) {
    write('index.tsx', bundleBreak);
  } else if (/TAP_CRASH/.test(text)) {
    write('index.tsx', good('TAP_CRASH boom'));
  } else if (/BREAK_RENDER|BREAK_ALWAYS/.test(text)) {
    breakAgain = /BREAK_ALWAYS/.test(text);
    write('index.tsx', renderBreak);
  } else {
    const label = text.replace(/[^a-z ]/gi, '').slice(0, 30);
    write('index.tsx', good(label));
    const id = tool('Edit', { file_path: path.join(process.cwd(), 'index.tsx'), old_string: 'a', new_string: 'a' });
    result(id);
  }
  write('NOTES.md', `notes ${Date.now()}\n`);
  const said = isFix ? 'It works again.' : overnight ? 'I made the add button bigger.\nSUMMARY: Bigger add button: you tap it 41 times a week' : 'Done it.';
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said }] } });
  out({ type: 'result', is_error: false, result: 'Done it.', session_id: sid });
});
rl.on('close', () => process.exit(0));
