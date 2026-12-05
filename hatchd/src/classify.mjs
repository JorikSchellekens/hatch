// Where does a request said on home go? (SPEC 4.0 "Where requests go")
//   new  - make a new app
//   home - change the home screen (layout, dock, icons, widgets, theme)
//   ask  - unsure: the bar asks with two choices
// Clear cases are decided by rules in microseconds; the rest get one small,
// tool-less claude call. Inside a mini-app there is nothing to classify.
import { config } from './config.mjs';
import { claudeOnce } from './claude.mjs';
import { guessName } from './apps.mjs';

const HOME = /\b(home ?screen|my home|dock|wallpaper|widgets?|grid|app icons?|icons|layout|drawer|folders?|launcher|every ?thing|all (my |the )?apps|rounder|denser|font)\b/i;
const NEW = /^(hey |ok |please |hatch,? )*((can|could|would) you )?(make|build|create|write|design|give)( me| us)?\b|\b(an?|my own) (\w+ ){0,4}app\b|\bi (want|need) an? /i;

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
    target: { type: 'string', enum: ['new', 'home', 'unsure'] },
    name: { type: 'string', description: 'For new: a short title-case app name, 1 to 3 words' },
  },
  required: ['target'],
};

const PROMPT = (text) =>
  `A person typed this into the search bar of their phone's home screen, which can make new mini-apps or change itself:\n\n"${text}"\n\n` +
  `Decide: "new" if they want a new app or tool, "home" if they want to change the home screen itself (layout, dock, icons, widgets, ` +
  `colours, how everything looks), "unsure" if it could reasonably be either. For "new", also give a short app name.`;

export async function classifyWithClaude(text) {
  const t0 = Date.now();
  const r = await claudeOnce(
    config.apps,
    ['-p', '--model', config.classifyModel, '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA), '--tools', '', '--no-session-persistence', PROMPT(text)],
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
  if (!out || !['new', 'home', 'unsure'].includes(out.target)) return { target: 'ask', ms: Date.now() - t0 };
  return {
    target: out.target === 'unsure' ? 'ask' : out.target,
    name: out.name ? out.name.trim().slice(0, 40) : guessName(text),
    ms: Date.now() - t0,
  };
}

export async function classify(text) {
  return classifyByRules(text) ?? (await classifyWithClaude(text));
}
