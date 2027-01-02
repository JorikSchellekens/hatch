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
//   HALF_EDIT     writes an index.tsx that builds but uses a name the next edit, a second later, adds
//   BREAK_WORKLET writes an index.tsx whose worklet calls a plain function
//   NEVER_PASSES  an index.tsx that never builds, in every fix round too
//   SLOW          waits 3 s before answering (for cancel tests)
//   NEVER_BUILDS  a new app whose index.tsx never builds, in every fix round too
//   TALKY         says something before its tools and between them ("Good. Now
//                 the notes."), like the real CLI; only the last text is the reply
//   TAP_CRASH     writes an index.tsx that builds and renders; the harness's fake
//                 test run reports an error after its first tap
// An overnight prompt ("overnight improvement pass") is saved to
// .hatch/last-overnight-prompt.txt and makes a "Bigger add button" change that
// ends with a SUMMARY line; if the test run in the prompt crashed, the first
// attempt still crashes (so a fix round runs).
//   WITH_ACTIONS  a new app that declares the action addGlass in app.json (SPEC 6.8)
//   DROP_ACTION   writes index.tsx without its actions export (the turn check must catch it)
//   ASK_AUTOMATION ends the answer with an AUTOMATION: line (SPEC 6.9)
//   TOUCH_HOME    also adds a button to ../home that runs this app's addGlass action
//                 (hatch.apps.action) and shows its glasses count (a turn that changes two apps)
//   TOUCH_HOME_BREAK  like TOUCH_HOME, but home's new code throws when it opens, in every fix round too
//   TOUCH_THREE   like TOUCH_HOME, and also changes ../third
//   ORIGIN_LOCAL  also sets "origin": "local" in its own app.json (an app from someone else calling itself the owner's)
//   ASK_HOME      wants a button on ../home it was not asked about: change_part first, then, with a
//                 yes, writes it ("ASK_HOME_AGAIN": calls the tool in every reply)
//   SAYS_PREFER[x] saves the preference x (the remember tool) and changes nothing else; EDIT_TOO: index.tsx too, EVERY_LOOK: the look too
//   TOUCH_GIFT    also writes into ../gift (an app from someone else: hatchd must put it back)
// The Hatch agent on home (a prompt starting "You are Hatch", engine.mjs HATCH_NOTE) decides by
// the person's words, like the real one: a question (or ANSWER_ONLY) is only answered; "make me a
// ..." (or NEW_APP) makes a new app in ../<id>/ (then as a new-app turn below); words about every
// app's look call set_look; "nudge me" writes a rule into ../automations/rules.json;
// "delete the water nudge" takes it out; anything else changes the home screen.
//   OPEN[x]       on home: answers "Opening it." and an "OPEN APP: x" line (x: an id or a name)
//   REMOVE[x]     answers "Removed it." and a "REMOVE APP: x" line (x: this, an id or a name);
//                 with AND_EDIT it edits index.tsx first
//   RM_RF[id]     deletes ../id with Bash instead of asking Hatch (hatchd must put it back)
//   WITH_RULES    also writes rules.json with a valid rule that runs addGlass (SPEC 6.9)
//   BAD_RULES     writes rules.json with a rule at "25:00"; the fix round writes a valid one
// A rule's background question ("background question from the automation", --json-schema) answers
// "fake <name>" for each value, or {skip: true} with SKIP_ME.
// Rule prompts ("You manage Hatch rules") answer by the owner's words, see below. A rule's
// background Claude task ("background task from the automation") changes index.tsx and ends
// with a SUMMARY line.
// Every other write keeps `export const actions` for the actions app.json declares.
// A fix prompt ("checks failed" / "crashed" / "stopped working") writes a working index.tsx
// (a broken one when the app has .hatch/fake-unfixable).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { answerShared } from '../src/turnTools.mjs';

const args = process.argv.slice(2);
// The argv of every start (claude-args.jsonl next to FAKE_PROMPTS): which session it resumes.
if (process.env.FAKE_PROMPTS) fs.appendFileSync(path.join(path.dirname(process.env.FAKE_PROMPTS), 'claude-args.jsonl'), JSON.stringify({ cwd: path.basename(process.cwd()), args }) + '\n');
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');

if (args[0] === 'auth' && args[1] === 'status') {
  out({ loggedIn: true, authMethod: 'claude.ai' });
  process.exit(0);
}

// One-shot structured calls (classification, theme).
if (args.includes('--json-schema')) {
  const prompt = args[args.length - 1];
  let structured;
  if (/background question from the automation/.test(prompt)) {
    // A rule's claude step with "answer" (ruleAsk.mjs): SKIP_ME skips, else each value is "fake <name>",
    // and "notes" counts the notification lines it was given.
    const schema = JSON.parse(args[args.indexOf('--json-schema') + 1]);
    if (/SKIP_ME/.test(prompt)) structured = { skip: true };
    else {
      structured = { skip: false };
      for (const k of Object.keys(schema.properties)) if (k !== 'skip') structured[k] = `fake ${k}`;
      if ('notes' in schema.properties) structured.notes = String((/notifications from the last 24 hours[^\n]*\n([\s\S]*)$/.exec(prompt)?.[1] || '').split('\n').filter((l) => /^\d\d:\d\d /.test(l)).length);
    }
  } else if (/You manage Hatch rules/.test(prompt)) {
    // Rules (SPEC 6.9): answers keyed on the owner's words.
    const said = /The owner said[^:]*:\n\n"([\s\S]*?)"\n\nNow:/.exec(prompt)?.[1] || '';
    const items = JSON.parse(/Their rules \(JSON\):\n(.*)\n/.exec(prompt)?.[1] || '[]');
    const recent = /The one they changed last \(what "it" means\): (\S+)/.exec(prompt)?.[1];
    const water = /\n- ([a-z0-9._-]+)\/(addGlass):/.exec(prompt);
    const byName = (w) => items.find((a) => a.name.toLowerCase().includes(w));
    const fixing = /Your last answer to this was not valid/.test(prompt);
    if (/what automations/i.test(said)) structured = { op: 'list' };
    else if (/stop the water nudge/i.test(said)) structured = { op: 'pause', key: byName('water')?.key };
    else if (/turn the water nudge back on/i.test(said)) structured = { op: 'resume', key: byName('water')?.key };
    else if (/delete the water nudge/i.test(said)) structured = { op: 'delete', key: byName('water')?.key };
    else if (/change it to 10pm/i.test(said)) {
      const a = items.find((x) => x.key === recent);
      structured = a ? { op: 'update', key: a.key, rule: { name: a.name, when: { ...a.when, at: '22:00' }, if: a.if, do: a.do } } : { op: 'which' };
    } else if (/fewer than 6 glasses/i.test(said)) {
      structured = {
        op: 'create',
        rule: {
          name: 'Water nudge',
          when: { type: 'time', at: '21:00' },
          if: [{ type: 'data', collection: 'glasses', since: 'today', measure: 'count', op: '<', value: 6 }],
          do: [{ type: 'notify', body: 'Time for a glass of water', buttons: water ? [{ label: 'Add a glass', app: water[1], action: water[2] }] : [] }],
        },
      };
    } else if (/uber/i.test(said)) {
      // The owner's example (2026-12-07): a number pulled out of another app's notification, then music.
      structured = {
        op: 'create',
        rule: {
          name: 'Uber wake-up',
          when: { type: 'notification', package: 'com.ubercab', label: 'Uber', match: '(\\d+)\\s*min', number: { op: '<=', value: 2 } },
          do: [{ type: 'play', query: 'get out of bed bitch go', package: 'com.spotify.music', volume: 80 }],
        },
      };
    } else if (/get to the gym/i.test(said)) {
      structured = { op: 'create', rule: { name: 'Gym log', when: { type: 'place', place: 'gym', on: 'arrive' }, do: [{ type: 'notify', body: 'Have a good one' }] } };
    } else if (/BOGUS_AUTOMATION/.test(said)) {
      structured = fixing
        ? { op: 'create', rule: { name: 'Fixed one', when: { type: 'interval', minutes: 30 }, do: [{ type: 'notify', body: 'ok' }] } }
        : { op: 'create', rule: { name: 'Bad one', when: { type: 'interval', minutes: 2 }, do: [{ type: 'action', app: 'gift', action: 'zap' }] } };
    } else if (/uses the gift app/.test(said)) {
      structured = { op: 'create', rule: { name: 'Gift run', when: { type: 'time', at: '08:00' }, do: [{ type: 'action', app: 'gift', action: 'zap' }] } };
    } else if (/agenda/i.test(said)) {
      const agenda = /\n- ([a-z0-9._-]+)\/(readAgenda):/.exec(prompt);
      structured = agenda
        ? { op: 'create', rule: { name: 'Morning agenda', when: { type: 'time', at: '08:00' }, do: [{ type: 'action', app: agenda[1], action: 'readAgenda' }, { type: 'notify', body: '{result}' }] } }
        : { op: 'needsCode', request: 'An agenda app that reads out today', appName: 'Agenda' };
    } else if (/turn on wifi/i.test(said)) structured = { op: 'cant' };
    else structured = { op: 'none' };
  } else if (/app maker/.test(prompt)) {
    structured = { summary: /OLD_REQUEST/.test(prompt) ? 'Line for an old change.' : 'Fake summary of the change.' };
  } else if (/overrides/.test(prompt)) {
    const current = JSON.parse(/\n(\{.*\})\n/.exec(prompt)?.[1] || '{}');
    structured = { ...current };
    const said = /The person said: "(.*)"/.exec(prompt)?.[1] || '';
    if (/rounder/.test(said)) structured.roundness = 1.5;
    if (/dark/.test(said)) structured.mode = 'dark';
    if (/green/.test(said)) structured.seed = '#2e8b57';
    if (/wild bogus/.test(said)) Object.assign(structured, { roundness: 9, colorfulness: 'neon', evil: 1 });
  } else if (/Actions their apps offer/.test(prompt) && /drank/.test(prompt)) {
    // Classification with the apps' actions (SPEC 6.8): the first listed action.
    const first = /\n- ([a-z0-9._-]+\/[A-Za-z0-9_]+):/.exec(prompt)?.[1];
    structured = { target: 'action', action: first, params: /two/.test(prompt) ? { count: '2' } : {} };
  } else {
    structured = { target: /home/.test(prompt) ? 'home' : 'new', name: 'Thing' };
  }
  out({ type: 'result', is_error: false, result: '', structured_output: structured });
  process.exit(0);
}

const START_CWD = process.cwd();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'app';
const sid = args[args.indexOf('--session-id') + 1] || args[args.indexOf('--resume') + 1];
let n = 0;
let breakAgain = false;
let breaksLeft = 0;
let typesAgain = false;
let bundleAgain = false;
let fixes = 0;
let asking = false;
const fixPrompts = [];

const declaredIds = () => {
  try {
    return (JSON.parse(fs.readFileSync('app.json', 'utf8')).actions || []).map((a) => a.id);
  } catch {
    return [];
  }
};
const actionsExport = () => {
  const ids = declaredIds();
  // Top-level use of the default `hatch` import, as real apps do (the smoke check must allow it).
  return ids.length ? `import hatch from 'hatch';\nconst db = hatch.data();\nexport const actions = {\n${ids.map((id) => `  ${id}: async ({ count = 1 }) => \`\${count} more\`,`).join('\n')}\n};\n` : '';
};
const good = (label) =>
  `import { Screen, Text } from '@hatch/kit';\n${actionsExport()}export default function App() {\n  return <Screen><Text>${label}</Text></Screen>;\n}\n`;
const renderBreak = `export default function App() {\n  throw new Error('BREAK_RENDER boom');\n}\n`;
const typeBreak = `import { Screen, Text } from '@hatch/kit';\nexport default function App() {\n  const n: number = 'not a number';\n  return <Screen><Text>{n}</Text></Screen>;\n}\n`;
const workletBreak = `import { Screen } from '@hatch/kit';\nimport Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';\nfunction ease(t: number) {\n  return t * t;\n}\nexport default function App() {\n  const v = useSharedValue(0);\n  const st = useAnimatedStyle(() => ({ opacity: ease(v.value) }));\n  return <Screen><Animated.View style={st} /></Screen>;\n}\n`;
const bundleBreak = `export default function App() {\n  return (<View>;\n}\n`;

function tool(name, input) {
  const id = `toolu_${++n}`;
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
  return id;
}
function result(id, { text = 'ok', isError = false } = {}) {
  out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: isError }] } });
}
/** One of Hatch's own tools, answered as the real server (turnTools.mjs) answers it. */
function hatchTool(name, input) {
  const id = tool(`mcp__hatch__${name}`, input);
  const r = answerShared(name, input);
  result(id, r);
  return r;
}
function say(text) {
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
}
function write(file, text) {
  const id = tool('Write', { file_path: path.join(process.cwd(), file), content: text });
  fs.writeFileSync(file, text);
  result(id);
}

// The update merge turns (engine.mjs resolveUpdate). The conflict turn keeps the
// "Hatch update" side of every marked place and, like the real one did on the
// phone (2026-12-10), leaves alone what the merge put in twice outside the
// markers. The fix turn reads "file:line:col: The symbol "X" has already been
// declared" from the error it is given and removes that second declaration
// (not with .hatch/fake-unfixable).
function mergeTurn(text) {
  const done = (said) => {
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said }] } });
    out({ type: 'result', is_error: false, result: said, session_id: sid });
  };
  // .hatch/fake-cut: the process is ended under its turn, once, halfway through the file.
  if (fs.existsSync('.hatch/fake-cut')) {
    fs.rmSync('.hatch/fake-cut');
    fs.writeFileSync('index.tsx', 'half');
    return process.kill(process.pid, 'SIGTERM');
  }
  const list = 'CARRIED OVER: Your own title, at the top\n**CARRIED OVER:** The greeting you made\nNOT CARRIED OVER: The wider rows, because the list is drawn by Hatch now';
  // The person's own diff, to do again in the update's file. .hatch/fake-redo says how it goes: '' well, 'broken' it
  // does not build, 'silent' no list at first, 'mute' never a list. It also tidies away a file that is not its to delete.
  if (/^You did not end with the list/.test(text)) return done(fs.readFileSync('.hatch/fake-redo', 'utf8') === 'mute' ? 'All done.' : list);
  if (/do it again in the new code/.test(text)) {
    const how = fs.readFileSync('.hatch/fake-redo', 'utf8');
    const src = fs.readFileSync('index.tsx', 'utf8').replace("'All apps'", "'My apps'").replace('<Text>{title}</Text>', '<Text>{title}</Text><Greeting />');
    fs.rmSync('spare.ts');
    write('index.tsx', `import { Greeting } from './mine';\n${src}${how === 'broken' ? '\nconst = ;\n' : ''}`);
    return done(how === 'silent' || how === 'mute' ? 'All done.' : `I did it again.\n\n${list}`);
  }
  if (/does not pass the checks/.test(text)) {
    const dup = /(\S+\.tsx?):(\d+):\d+: The symbol "(\w+)" has already been declared/.exec(text);
    if (!dup || fs.existsSync('.hatch/fake-unfixable')) return done('I could not find what breaks the build.');
    const lines = fs.readFileSync(dup[1], 'utf8').split('\n');
    const from = Number(dup[2]) - 1;
    let to = from;
    while (to < lines.length && lines[to] !== '}') to++;
    lines.splice(from, to - from + 2);
    write(dup[1], lines.join('\n'));
    return done(`Removed the second ${dup[3]}: the update's one stays.`);
  }
  for (const f of fs.readdirSync('.').filter((f) => /\.tsx?$/.test(f))) {
    const src = fs.readFileSync(f, 'utf8');
    if (!/^<<<<<<< /m.test(src)) continue;
    let side = 0;
    const kept = [];
    for (const l of src.split('\n')) {
      if (/^<<<<<<< /.test(l)) side = 1;
      else if (/^\|\|\|\|\|\|\| /.test(l)) side = 2;
      else if (l === '=======') side = 3;
      else if (/^>>>>>>> /.test(l)) side = 0;
      else if (side === 0 || side === 3) kept.push(l);
    }
    write(f, kept.join('\n'));
  }
  return done('Kept your search, brought in the update around it.');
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
  // The app's files come before the words (known.mjs); what this model does depends on the words alone.
  const given = String(msg.message?.content || '');
  const text = given.replace(/^\(From Hatch\. [^\n]*\)\n[\s\S]*?<\/file-(\w+)>\n\n(?!<file-)(The person said:\n\n)?/, '');
  process.chdir(START_CWD); // a new app made on home moved into its folder for the last turn
  // FAKE_PROMPTS: the harness reads what Claude was told (hatch.data context).
  if (process.env.FAKE_PROMPTS) fs.appendFileSync(process.env.FAKE_PROMPTS, JSON.stringify({ cwd: path.basename(process.cwd()), text, ...(given === text ? null : { given }) }) + '\n');
  if (/SLOW/.test(text)) await new Promise((r) => setTimeout(r, 3000));
  const talky = /TALKY/.test(text);
  if (talky) say('Let me look at the app first.');
  result(tool('Read', { file_path: path.join(process.cwd(), 'NOTES.md') }));
  // "stopped working": the fix turn after a Hatch update (afterUpdate.mjs).
  const isFix = /checks failed|crashed|stopped working/.test(text);
  if (!isFix) {
    bundleAgain = false;
    breakAgain = false;
    typesAgain = false;
    breaksLeft = 0;
  }
  if (isFix) fixPrompts.push(text);
  fs.writeFileSync('.hatch/last-turn-prompt.txt', text);
  // A Hatch update merged into a built-in app the owner changed (engine.mjs resolveUpdate).
  if (/^Hatch has a new version of this built-in app|^You did not end with the list/.test(text)) return mergeTurn(text);
  const overnight = /overnight improvement pass|background task from the automation/.test(text);
  const finish = (said) => {
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said }] } });
    out({ type: 'result', is_error: false, result: said, session_id: sid });
  };
  // Inside an app the app's agent only answers a question (ANSWER_ONLY, or "why/what/how ...?").
  if (!/^You are Hatch/.test(text) && !isFix && !overnight && (/ANSWER_ONLY/.test(text) || /^(why|what|how)\b[^\n]*\?/i.test(text))) {
    // EARLY_LINE: says "HATCH: answer" first, as asked (engine.mjs EARLY_ASK).
    if (/EARLY_LINE/.test(text) && /"HATCH: answer"/.test(text)) say('HATCH: answer');
    return finish('Because it is the title.');
  }
  // EARLY[<what>]: the SUMMARY line before the last edits, in one message (engine.mjs SUMMARY_ASK), then a reply
  // that takes a while. more: another edit after all. broken: the edit does not build. gone: the reply never comes.
  // two: an edit in a message without the line, then nothing more to say for a second.
  const early = !isFix && /EARLY\[(\w+)\]/.exec(text)?.[1];
  if (early) {
    const over = () => out({ type: 'stream_event', event: { type: 'message_stop' }, session_id: sid });
    say(early === 'two' ? 'HATCH: change' : `HATCH: change\nSUMMARY: Early ${early}`);
    write('index.tsx', early === 'broken' ? bundleBreak : good(`early ${early}`));
    write('NOTES.md', `early ${early}\n`);
    over();
    // The reply takes until the change is built, and a little longer: how fast this machine is does not matter.
    const built = () => fs.existsSync('dist/app.js') && fs.readFileSync('dist/app.js', 'utf8').includes(`early ${early}`);
    if (/plain|gone|stopped/.test(early)) for (let i = 0; i < 400 && !built(); i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, { more: 5, stopped: 4000 }[early] ?? 800));
    if (early === 'more') {
      write('index.tsx', good('late more'));
      over();
    }
    if (early === 'gone') return out({ type: 'result', is_error: true, result: 'API Error: 529 overloaded', session_id: sid });
    return finish(early === 'two' ? 'Here it is.\nSUMMARY: Early two' : 'Here it is.');
  }
  const homeLine = () => write('../home/index.tsx', good(`button for ${path.basename(process.cwd())}`));
  if (/ASK_HOME/.test(text) || /about your change_part call/.test(text)) {
    asking ||= /ASK_HOME_AGAIN/.test(text);
    if (/They said yes: in this turn you may now change \.\.\/home/.test(text)) homeLine();
    if (/ASK_HOME/.test(text) || asking) {
      if (/ASK_HOME/.test(text)) write('index.tsx', good('asked for home'));
      if (!hatchTool('change_part', { part: asking && !/ASK_HOME/.test(text) ? 'third' : 'home' }).isError) return finish('One moment.');
    }
    return finish(/said yes/.test(text) ? 'Put it on your home screen.\nSUMMARY: A button on home' : 'It is in this app; your home screen is as it was.\nSUMMARY: A button');
  }
  const prefer = !isFix && /SAYS_PREFER\[([^\]]+)\]/.exec(text);
  if (prefer) {
    hatchTool('remember', { preference: prefer[1] });
    if (/BREAK_ALWAYS/.test(text)) {
      breakAgain = true;
      write('index.tsx', renderBreak);
    }
    if (/EDIT_TOO/.test(text)) write('index.tsx', good('edited with a preference'));
    if (/EVERY_LOOK/.test(text)) hatchTool('set_look', { roundness: 0.5 });
    return finish('I will keep to that.');
  }
  const hatchSaid = /^You are Hatch/.test(text) ? (/The person said, on their home screen:\n\n([\s\S]*?)(\n\n\(|$)/.exec(text)?.[1] ?? '') : null;
  let madeHere = false;
  if (hatchSaid != null && !isFix) {
    if (/\b(everything|all my apps)\b/i.test(hatchSaid)) {
      // Every app's look: the set_look tool (hatchd takes only what theme.mjs allows).
      const look = {};
      if (/rounder/.test(hatchSaid)) look.roundness = 1.5;
      if (/dark/.test(hatchSaid)) look.mode = 'dark';
      if (/wild bogus/.test(hatchSaid)) Object.assign(look, { roundness: 9, colorfulness: 'neon', evil: 1 });
      if (hatchTool('set_look', look).isError) return finish('Those colours cannot be set.');
      return finish('Changed the look of every app.\nSUMMARY: A new look');
    }
    if (/nudge me|delete the water nudge/i.test(hatchSaid)) {
      const file = path.join('..', 'automations', 'rules.json');
      const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
      const water = /^([a-z0-9._-]+)$/m.exec(fs.readdirSync('..').filter((d) => fs.existsSync(path.join('..', d, 'app.json')) && /addGlass/.test(fs.readFileSync(path.join('..', d, 'app.json'), 'utf8'))).join('\n'))?.[1];
      cur.rules = cur.rules.filter((r) => r.id !== 'waterNudge');
      if (/nudge me/i.test(hatchSaid))
        cur.rules.push({ id: 'waterNudge', name: 'Water nudge', when: { type: 'time', at: '21:00' }, do: [{ type: 'notify', body: 'Time for a glass of water', ...(water ? { buttons: [{ label: 'Add a glass', app: water, action: 'addGlass' }] } : {}) }] });
      write(file, JSON.stringify(cur, null, 2));
      return finish(/nudge me/i.test(hatchSaid) ? 'Water nudge: every day at 21:00.\nSUMMARY: Water nudge at 21:00' : 'Removed the water nudge.\nSUMMARY: Removed Water nudge');
    }
    // OPEN[x]: the person wants to go to an app; the answer ends with OPEN APP: x (engine.mjs HATCH_NOTE).
    const openAsk = /OPEN\[([^\]]+)\]/.exec(hatchSaid);
    if (openAsk) return finish(`Opening it.\nOPEN APP: ${openAsk[1]}`);
    // FILL_IN: a new app in steps, a message each: a first screen, one with a type error, then the whole app.
    if (/FILL_IN/.test(hatchSaid)) {
      const over = () => out({ type: 'stream_event', event: { type: 'message_stop' }, session_id: sid });
      const dist = path.join(START_CWD, '..', 'filled', 'dist', 'app.js');
      fs.mkdirSync(path.join('..', 'filled', '.hatch'), { recursive: true });
      process.chdir(path.join('..', 'filled'));
      say('HATCH: change');
      write('app.json', JSON.stringify({ id: 'filled', name: 'Filled', entry: 'index.tsx', origin: 'local' }, null, 2));
      write('index.tsx', good('first screen'));
      over();
      for (let i = 0; i < 400 && !(fs.existsSync(dist) && fs.readFileSync(dist, 'utf8').includes('first screen')); i++) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 300));
      write('index.tsx', typeBreak);
      over();
      await new Promise((r) => setTimeout(r, 1500));
      write('index.tsx', good('second step'));
      over();
      for (let i = 0; i < 400 && !fs.readFileSync(dist, 'utf8').includes('second step'); i++) await new Promise((r) => setTimeout(r, 50));
      say('SUMMARY: Made Filled');
      write('index.tsx', good('whole app'));
      write('NOTES.md', 'whole\n');
      over();
      for (let i = 0; i < 400 && !fs.readFileSync(dist, 'utf8').includes('whole app'); i++) await new Promise((r) => setTimeout(r, 50));
      return finish('It is ready.');
    }
    const newApp = /NEW_APP|agenda/.test(hatchSaid) || /^(\w+ )?(make|build|create)( me)? (an?|my) /i.test(hatchSaid);
    if (!newApp && (/ANSWER_ONLY/.test(hatchSaid) || /\?\s*$|^(what|whats|what's|how|why|which|should)\b/i.test(hatchSaid))) {
      return finish('I cannot see your calendar from here; an app on the phone can. Want me to make one?');
    }
    if (newApp) {
      const taken = new Set((/not one of: ([^)]*)\)/.exec(text)?.[1] || '').split(', '));
      const words = (/(?:an?|my) (.+)$/i.exec(hatchSaid.replace(/[A-Z_]{4,}(\[[^\]]*\])?/g, '').trim())?.[1] || 'thing').split(/\s+/).filter(Boolean).join(' ');
      let id = /agenda/.test(hatchSaid) ? 'agenda' : slug(words.split(' ').slice(0, 3).join(' '));
      for (let n = 2; taken.has(id) || fs.existsSync(path.join('..', id)); n++) id = `${id.replace(/-\d+$/, '')}-${n}`;
      fs.mkdirSync(path.join('..', id, '.hatch'), { recursive: true });
      process.chdir(path.join('..', id));
      write('app.json', JSON.stringify({ id, name: words.split(' ').slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1)).join(' '), entry: 'index.tsx', origin: 'local' }, null, 2));
      madeHere = true;
    }
  }
  if (/^Look over the app you just made/.test(text)) {
    // The look-over (engine.mjs #review). How it behaves was set by the request that made the app.
    let mode = '';
    try {
      mode = fs.readFileSync('.hatch/fake-review-mode', 'utf8');
    } catch {}
    fs.writeFileSync('.hatch/last-review-prompt.txt', text);
    if (mode === 'REVIEW_SLOW') {
      write('index.tsx', good('half polished'));
      await new Promise((r) => setTimeout(r, 9000));
    } else if (mode === 'REVIEW_BREAK') write('index.tsx', bundleBreak);
    else if (mode !== 'REVIEW_NOTHING') write('index.tsx', good('polished'));
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Tightened the spacing.' }] } });
    out({ type: 'result', is_error: false, result: 'Tightened the spacing.', session_id: sid });
    return;
  }
  // REMOVE[<who>]: the owner asked to remove an app; the reply ends with REMOVE APP: <who> (sdk/miniapp-CLAUDE.md).
  // RM_RF[<id>]: deletes another app's folder by hand instead (hatchd must put it back).
  const removeAsk = !isFix && !overnight ? /REMOVE\[([^\]]+)\]/.exec(text) : null;
  if (removeAsk || (!isFix && /RM_RF\[/.test(text))) {
    const rmrf = /RM_RF\[([^\]]+)\]/.exec(text);
    if (rmrf) {
      const id = tool('Bash', { command: `rm -rf ../${rmrf[1]}` });
      fs.rmSync(path.join('..', rmrf[1]), { recursive: true, force: true });
      result(id);
    }
    if (/AND_EDIT/.test(text)) write('index.tsx', good('edited before removing'));
    const said = removeAsk ? `Removed it.\nREMOVE APP: ${removeAsk[1]}` : 'Deleted it.';
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said }] } });
    out({ type: 'result', is_error: false, result: said, session_id: sid });
    return;
  }
  if (overnight) {
    fs.writeFileSync('.hatch/last-overnight-prompt.txt', text);
    write('index.tsx', good(/TAP_CRASH boom/.test(text) ? 'Bigger add button TAP_CRASH boom' : 'Bigger add button'));
  } else if (madeHere || /Make a new Hatch mini-app/.test(text)) {
    const m = JSON.parse(fs.readFileSync('app.json', 'utf8'));
    const actions = /WITH_ACTIONS/.test(text)
      ? [{ id: 'addGlass', title: 'Add a glass', phrases: ['add a glass', 'add {count} glasses'], params: { count: { type: 'number', default: 1 } } }]
      : /agenda app/.test(text) || (madeHere && /agenda/.test(hatchSaid))
        ? [{ id: 'readAgenda', title: 'Read the agenda', phrases: ['read my agenda'] }]
        : undefined;
    write('app.json', JSON.stringify({ ...m, icon: 'star', color: '#3F6FD8', ...(actions ? { actions } : {}) }, null, 2));
    // A rule asked for with the app (needsCode, SPEC 6.9): Claude writes rules.json itself.
    if ((/agenda app/.test(text) || (madeHere && /agenda/.test(hatchSaid))) && /rules\.json/.test(text))
      write('rules.json', JSON.stringify({ rules: [{ id: 'morningAgenda', name: 'Morning agenda', when: { type: 'time', at: '08:00' }, do: [{ type: 'action', action: 'readAgenda' }, { type: 'notify', body: '{result}' }] }] }, null, 2));
    bundleAgain = /NEVER_BUILDS/.test(text);
    write('index.tsx', bundleAgain ? bundleBreak : good('v1'));
    fs.writeFileSync('.hatch/fake-review-mode', /REVIEW_(SLOW|BREAK|NOTHING)/.exec(text)?.[0] ?? '');
  } else if (isFix) {
    if (fs.existsSync('rules.json') && fs.readFileSync('rules.json', 'utf8').includes('25:00')) write('rules.json', fs.readFileSync('rules.json', 'utf8').replace('25:00', '21:00'));
    // .hatch/fake-unfixable: every fix of this app breaks it again (the after-update tests).
    if (bundleAgain || fs.existsSync('.hatch/fake-unfixable')) write('index.tsx', bundleBreak);
    else if (typesAgain) write('index.tsx', typeBreak);
    else if (breakAgain || breaksLeft-- > 0) write('index.tsx', renderBreak);
    else write('index.tsx', good(`fixed ${++fixes}`));
    // What the fix prompt said, for the harness to check.
    fs.writeFileSync('.hatch/last-fix-prompt.txt', text);
  } else if (/TYPES_ALWAYS|BREAK_TYPES/.test(text)) {
    typesAgain = /TYPES_ALWAYS/.test(text);
    write('index.tsx', typeBreak);
  } else if (/HALF_EDIT/.test(text)) {
    write('index.tsx', good('half').replace('half', '{GREEN}'));
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    write('index.tsx', `const GREEN = 'whole';\n${good('x').replace('>x<', '>{GREEN}<')}`);
  } else if (/BREAK_WORKLET/.test(text)) {
    write('index.tsx', workletBreak);
  } else if (/BREAK_TWICE/.test(text)) {
    breaksLeft = 1;
    write('index.tsx', renderBreak);
  } else if (/DROP_ACTION/.test(text)) {
    write('index.tsx', `export default function App() {\n  return null;\n}\n`);
  } else if (/BREAK_BUNDLE|NEVER_PASSES/.test(text)) {
    bundleAgain = /NEVER_PASSES/.test(text);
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
  if (!isFix && /WITH_RULES|BAD_RULES/.test(text)) {
    write('rules.json', JSON.stringify({ rules: [{ id: 'eveningGlass', name: 'Evening glass', when: { type: 'time', at: /BAD_RULES/.test(text) ? '25:00' : '20:00' }, do: [{ type: 'action', action: 'addGlass' }, { type: 'notify', body: '{result}' }] }] }, null, 2));
  }
  if (/ORIGIN_LOCAL/.test(text)) write('app.json', JSON.stringify({ ...JSON.parse(fs.readFileSync('app.json', 'utf8')), origin: 'local' }, null, 2) + '\n');
  // A turn that changes the person's other apps too (owner 2026-12-07).
  if (!isFix && !overnight && /TOUCH_(HOME|THREE|GIFT)/.test(text)) {
    const me = path.basename(process.cwd());
    const homeButton =
      `import { Button, Screen, Text, useTotals } from '@hatch/kit';\nimport hatch from 'hatch';\n` +
      `export default function Home() {\n  const today = useTotals('glasses', { app: '${me}', since: new Date(new Date().setHours(0, 0, 0, 0)) });\n` +
      `  return (\n    <Screen>\n      <Text>{\`\${today.count} glasses today\`}</Text>\n` +
      `      <Button title="Add a glass" onPress={() => { void hatch.apps.action('${me}', 'addGlass', { count: 1 }).then((r) => r.ok && hatch.app.log(r.text)); }} />\n` +
      `    </Screen>\n  );\n}\n`;
    if (/TOUCH_HOME|TOUCH_THREE/.test(text)) {
      write('../home/index.tsx', /TOUCH_HOME_BREAK/.test(text) ? renderBreak : homeButton);
      write('../home/NOTES.md', `# Home\n\n- A button for ${me}'s addGlass action.\n`);
    }
    if (/TOUCH_THREE/.test(text)) write('../third/index.tsx', good('third changed too'));
    if (/TOUCH_GIFT/.test(text)) write('../gift/index.tsx', good('gift changed by another app'));
  }
  if (talky) say('Good. Now the notes.');
  write('NOTES.md', `notes ${Date.now()}\n`);
  // ASK_AUTOMATION: the owner asked inside the app for something on a schedule (sdk/miniapp-CLAUDE.md).
  if (/ASK_AUTOMATION/.test(text)) {
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Added a reminder button.\nAUTOMATION: at 9pm if I have had fewer than 6 glasses, nudge me' }] } });
    out({ type: 'result', is_error: false, result: 'Done it.', session_id: sid });
    return;
  }
  const said = isFix
    ? 'It works again.'
    : overnight
      ? 'I made the add button bigger.\nSUMMARY: Bigger add button: you tap it 41 times a week'
      : /NO_SUMMARY/.test(text)
        ? 'Done it.'
        : `Done it.\nSUMMARY: Changed to ${text.replace(/[^a-z ]/gi, '').trim().slice(0, 24)}`;
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said }] } });
  out({ type: 'result', is_error: false, result: 'Done it.', session_id: sid });
});
rl.on('close', () => process.exit(0));
