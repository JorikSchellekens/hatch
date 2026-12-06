// Where does a request said on home go? (SPEC 4.0 "Where requests go")
//   new  - make a new app
//   home - change the home screen (layout, dock, icons, widgets, theme)
//   ask  - unsure: the bar asks with two choices
//   action - run one of the apps' actions (SPEC 6.8): {appId, action, params}
//   automation - something to happen on its own (SPEC 6.9): automations.mjs takes it
// Clear cases are decided by rules in microseconds; the rest get one small,
// tool-less claude call. Inside a mini-app there is nothing to classify.
import { config } from './config.mjs';
import { claudeOnce } from './claude.mjs';
import { guessName } from './apps.mjs';
import { fillParams } from './actions.mjs';

const HOME = /\b(home ?screen|my home|dock|wallpaper|widgets?|grid|app icons?|icons|layout|drawer|folders?|launcher|every ?thing|all (my |the )?apps|rounder|denser|font)\b/i;
const NEW = /^(hey |ok |please |hatch,? )*((can|could|would) you )?(make|build|create|write|design|give)( me| us)?\b|\b(an?|my own) (\w+ ){0,4}app\b|\bi (want|need) an? /i;

// Hatch's own look (SPEC 3.4): the bar and the sheets read home/ui.json, so
// these requests are home turns from anywhere, even inside an app.
const BAR = /\b(the |hatch |ask |search |bottom )bar\b|\bpill\b/i;
const NOT_BAR = /\bbar (chart|graph|code|tab)s?\b|\b(chocolate|candy|snack|progress|status|nav(igation)?|tool|side|title|app|menu|tab|scroll) ?bar\b/i;
const SHEETS = /\b(changes|conversation) (sheets?|cards?|panel|screen|list)\b|\b(the|hatch'?s?|all) sheets?\b(?! (music|of))/i;
const UI_VERB = /\b(smaller|bigger|larger|tinier|left|right|cent(er|re)d?|align(ed)?|move|grid|list|columns?|rounder|square|corners?|transparent|opacity|see-through|faded|label|words?|say|text|pictures?|images?|hide|show|size)\b/i;

// How "working away" looks (home/ui.json status): the dot or ring on a ready
// app's icon, the bar's line, and the notification when an app is ready.
const STATUS_UI = /\b(ready|working|needs[- ]you) (dots?|rings?|marks?|line)\b|\bnotif\w*\b[^.]*\b(apps?|changes?) (is |are )?(ready|done|finished)\b/i;

/** True for "make the bar smaller and left-aligned", "show the Changes cards as a grid". */
export function isHatchUiRequest(text) {
  const t = String(text || '');
  if (STATUS_UI.test(t) && !/\bmake (me|us) an?\b/i.test(t)) return true;
  if (!UI_VERB.test(t)) return false;
  if (BAR.test(t) && !NOT_BAR.test(t)) return true;
  return SHEETS.test(t);
}

export function classifyByRules(text) {
  const home = HOME.test(text);
  const isNew = NEW.test(text);
  if (home && !/\b(make|build|create)( me| us)? an? /i.test(text)) return { target: 'home' };
  if (isNew && !home) return { target: 'new', name: guessName(text) };
  return null;
}

const SCHEMA = {
  type: 'object',
  properties: {
    target: { type: 'string', enum: ['new', 'home', 'automation', 'unsure'] },
    name: { type: 'string', description: 'For new: a short title-case app name, 1 to 3 words' },
  },
  required: ['target'],
};

// With actions on the phone the answer may also name one of them.
const ACTION_SCHEMA = {
  type: 'object',
  properties: {
    target: { type: 'string', enum: ['new', 'home', 'action', 'automation', 'unsure'] },
    name: { type: 'string', description: 'For new: a short title-case app name, 1 to 3 words' },
    action: { type: 'string', description: 'For action: "<appId>/<actionId>" from the list' },
    params: { type: 'object', description: 'For action: parameter values from the words, by name', additionalProperties: { type: ['string', 'number', 'boolean'] } },
  },
  required: ['target'],
};

const PROMPT = (text) =>
  `A person typed this into the search bar of their phone's home screen, which can make new mini-apps or change itself:\n\n"${text}"\n\n` +
  `Decide: "new" if they want a new app or tool, "home" if they want to change the home screen itself (layout, dock, icons, widgets, ` +
  `colours, how everything looks), ` +
  `"automation" if they want something to happen on its own, later or again and again (a reminder, a nudge, something at a time or when something happens), or ask about or change their automations, ` +
  `"unsure" if it could reasonably be either. For "new", also give a short app name.`;

const actionLine = (a) =>
  `- ${a.appId}/${a.id}: "${a.title}" in ${a.appName}` +
  (Object.keys(a.params || {}).length ? ` (params: ${Object.entries(a.params).map(([k, p]) => `${k} ${p.type}${p.default !== undefined ? ` = ${JSON.stringify(p.default)}` : ''}`).join(', ')})` : '');

const ACTION_PROMPT = (text, actions) =>
  `A person said this to their phone's home screen, which runs their mini-apps' actions, makes new mini-apps, or changes itself:\n\n"${text}"\n\n` +
  `Actions their apps offer:\n${actions.map(actionLine).join('\n')}\n\n` +
  `Decide: "action" if the words ask to do one of these actions now (give "action" as appId/actionId and any params), ` +
  `"new" if they want a new app or tool (also give a short app name; questions about their data, like "how did my water go this week", are "new"), ` +
  `"home" if they want to change the home screen itself (layout, dock, icons, widgets, colours, how everything looks), ` +
  `"automation" if they want something to happen on its own, later or again and again (a reminder, a nudge, something at a time or when something happens), or ask about or change their automations, ` +
  `"unsure" if it could reasonably be more than one.`;

export async function classifyWithClaude(text, actions = []) {
  const t0 = Date.now();
  const acts = actions.slice(0, 40);
  const schema = acts.length ? ACTION_SCHEMA : SCHEMA;
  const prompt = acts.length ? ACTION_PROMPT(text, acts) : PROMPT(text);
  const r = await claudeOnce(
    config.apps,
    ['-p', '--model', config.classifyModel, '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--tools', '', '--no-session-persistence', prompt],
    { timeoutMs: 45000 }
  );
  let out = null;
  try {
    const j = JSON.parse(r.stdout);
    if (j.is_error) {
      const login = /not logged in|\/login|authentication/i.test(j.result || '');
      return { target: 'error', login, ms: Date.now() - t0, detail: j.result };
    }
    out = j.structured_output ?? (typeof j.result === 'string' ? JSON.parse(j.result) : null);
  } catch {}
  if (out?.target === 'action') {
    const [appId, id] = String(out.action || '').split('/');
    const a = acts.find((x) => x.appId === appId && x.id === id);
    // An action the list does not have: ask, never run something else.
    if (!a) return { target: 'ask', ms: Date.now() - t0 };
    return { target: 'action', appId, action: id, title: a.title, params: fillParams(a, out.params || {}), ms: Date.now() - t0 };
  }
  if (out?.target === 'automation') return { target: 'automation', ms: Date.now() - t0 };
  if (!out || !['new', 'home', 'unsure'].includes(out.target)) return { target: 'ask', ms: Date.now() - t0 };
  return {
    target: out.target === 'unsure' ? 'ask' : out.target,
    name: out.name ? out.name.trim().slice(0, 40) : guessName(text),
    ms: Date.now() - t0,
  };
}

/** On home: rules first, then Haiku (with the apps' actions, when there are any). */
export async function classify(text, actions = []) {
  return classifyByRules(text) ?? (await classifyWithClaude(text, actions));
}
