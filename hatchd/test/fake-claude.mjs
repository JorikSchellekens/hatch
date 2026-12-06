#!/usr/bin/env node
// A stand-in for the claude CLI, for hatchd tests on the Mac without spending
// real turns. It speaks the same stream-json protocol hatchd uses and edits
// files in its working directory. Markers in the prompt pick the behaviour:
//   BREAK_BUNDLE  writes index.tsx with a syntax error
//   BREAK_RENDER  writes an index.tsx that builds (the harness reports a render error)
//   BREAK_ALWAYS  like BREAK_RENDER, and the fix turn breaks it again
//   SLOW          waits 3 s before answering (for cancel tests)
// A fix prompt ("did not work" / "crashed") writes a working index.tsx.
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
let fixes = 0;

const good = (label) =>
  `import { Screen, Text } from '@hatch/kit';\nexport default function App() {\n  return <Screen><Text>${label}</Text></Screen>;\n}\n`;
const renderBreak = `export default function App() {\n  throw new Error('BREAK_RENDER boom');\n}\n`;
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
  const isFix = /did not work|crashed/.test(text);
  if (!isFix) breakAgain = false;
  if (/Make a new Hatch mini-app/.test(text)) {
    const m = JSON.parse(fs.readFileSync('app.json', 'utf8'));
    write('app.json', JSON.stringify({ ...m, icon: 'star', color: '#3F6FD8' }, null, 2));
    write('index.tsx', good('v1'));
  } else if (isFix) {
    write('index.tsx', breakAgain ? renderBreak : good(`fixed ${++fixes}`));
  } else if (/BREAK_BUNDLE/.test(text)) {
    write('index.tsx', bundleBreak);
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
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: isFix ? 'It works again.' : 'Done it.' }] } });
  out({ type: 'result', is_error: false, result: 'Done it.', session_id: sid });
});
rl.on('close', () => process.exit(0));
