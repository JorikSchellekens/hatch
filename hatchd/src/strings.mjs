// Status lines hatchd sends to the bar. Text and keys from design/COPY.md.
export const S = {
  start: 'Getting started…', // bar.status.start
  looking: 'Looking at your app…', // bar.status.looking
  changing: 'Making changes…', // bar.status.changing
  changingPart: (part) => `Changing ${part}…`, // bar.status.changingPart
  newApp: (name) => `Making ${name}…`, // bar.status.newApp
  icon: 'Drawing the icon…', // bar.status.icon
  tryingIt: 'Trying it out…', // bar.status.tryingIt
  fixing: 'Fixing a small problem…', // bar.status.fixing
  checking: 'Checking it over…', // bar.status.checking
  tryingOut: 'Trying your app out…', // bar.status.tryingOut
  polishing: 'Polishing the details…', // bar.status.polishing
  queued: 'Next in line…', // bar.status.queued
  queuedBusy: 'Two apps are being made. Yours is next.', // bar.status.queuedBusy
  askChange: (name) => `Also change ${name}?`, // bar.choose.change
  askRemove: (name) => `Also remove ${name}?`, // bar.choose.remove
  yes: 'Yes', // bar.choose.yes
  no: 'No', // bar.choose.no
  remembered: (lines) => `Saved for all your apps: ${lines.join('. ')}`, // bar.done.remembered
  gaveUp: "That change didn't work, so your app is as it was. Try saying it another way.", // bar.error.gaveUp
  couldntReach: "Couldn't reach Claude. Try again in a moment.", // bar.error.couldntHear
  fixingIt: 'Fixing it…', // bar.error.fixing
  fixIt: 'Fix it', // crash.fix (the request shown in the chat and History)
  theLook: 'Changing the look…', // bar.status.changingPart with {part} = "the look"
  thinking: 'Thinking…', // bar.status.thinking (every request until the agent answers or changes something)
  homeName: 'Home', // conversations.home (the name of home's conversations)
  untitled: 'Conversation', // conversations.untitled (no request in it yet)
  automation: 'Setting that up…', // bar.status.automation
  automationCheck: 'Checking…', // bar.status.automationCheck
  forgot: (name) => `Claude forgot what it learned in ${name}`, // sheet.forget.done (history card)
  expiredTitle: (name) => `${name} is put away`, // notify.expired.title
  expiredBody: 'Its time was up. Bring it back from Recently removed.', // notify.expired.body
  removed: (names) => `Removed ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}`, // bar.done.removed
  couldntRemove: (name) => `Couldn't remove ${name}`, // bar.done.couldntRemove
  /** A knob the person turned (knobs.mjs): what, and how it is now. */
  knob: (label, { type, options }, value, word) =>
    `${label}: ${type === 'switch' ? (value ? 'on' : 'off') : type === 'text' ? value : type === 'choice' ? (options[value]?.[0] ?? value) : (word ?? value)}`, // bar.done.knob
  keptFirst: (name) => `Keep ${name} as it was arranged`, // changes.keptFirst
  untested: 'Done, but Hatch could not test this change first.', // bar.done.untested
  untestedToo: (line) => `${line}. Hatch could not test this change first.`, // bar.done.untestedToo
  stepLooked: 'Looked at your app', // sheet.step.looked
  stepChanged: (part) => `Changed ${part}`, // sheet.step.changed
  stepChangedCount: (part, n) => `Changed ${part} · ${n} edits`, // sheet.step.changedCount
  stepTried: 'Tried it out', // sheet.step.triedIt
  stepFixed: 'Fixed a small problem', // sheet.step.fixed
  stepPolished: 'Polished the details', // sheet.step.polished
  stepUntested: 'Hatch could not test this change first', // sheet.step.untested
  stepTypeProblems: (n) => `Small type problems left: ${n}`, // sheet.step.typeProblems
  // Away from the app (COPY.md "Working away" and section 8)
  changingApp: (name) => `Changing ${name}…`, // bar.away.changing
  changesWorking: (n) => `${n} changes working…`, // bar.away.many
  noticeReady: (name) => `${name} is ready`, // notify.ready.title
  noticeChanged: (name) => `${name}: done`, // notify.changed.title
  noticeOpen: 'Tap to open it.', // notify.ready.body
  noticeNeeds: (name) => `${name} needs you`, // notify.needs.title
  noticeFailed: "That change didn't work, so it is as it was.", // notify.needs.failed
  noticeRemoved: "It didn't work out this time. Try saying it another way.", // notify.needs.removed
  noticeInterrupted: 'It stopped before it was done. Ask again to finish it.', // notify.needs.interrupted
  noticeSignIn: 'Sign in to Claude to finish it.', // notify.needs.signin
  noticeLimit: 'Claude needs a break. Ask again a bit later.', // notify.needs.limit
  noticeQuestion: 'It has a question for you.', // notify.needs.question
  // After a Hatch update (COPY.md "Getting fixed", SPEC 3.3)
  updateFixText: 'Fix after the Hatch update', // fixing.request (the request shown in the chat and History)
  updateMerge: 'Bring in the Hatch update', // fixing.merge.request (a built-in app's update merged with the owner's changes, in the chat)
  updateKept: 'Your changes, still there after the update:', // fixing.merge.kept
  updateLeft: 'Your changes that could not come along:', // fixing.merge.left
  updateMerged: 'Brought in the Hatch update and kept your changes.', // fixing.merge.done (when Claude said nothing)
  updateFixing: 'Fixing it after the update…', // fixing.status.start
  updateChecking: 'Checking it after the update…', // fixing.status.checking
};

/** A sheet step for a tool call: {kind, part?} or null (SPEC 4.2: steps collapsed into plain lines). */
export function sheetStep(tool) {
  const file = tool.input?.file_path || tool.input?.path || tool.input?.notebook_path || '';
  switch (tool.name) {
    case 'Read':
    case 'Glob':
    case 'Grep':
    case 'LS':
      return { kind: 'looked' };
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return changedStep(file);
    case 'Bash': {
      const cmd = String(tool.input?.command || '');
      const target = /(?:>|tee\s+(?:-a\s+)?)\s*["']?([\w./-]+\.(?:json|tsx|ts|jsx|js|md))\b/.exec(cmd)?.[1];
      if (target) return changedStep(target);
      if (/\bsed\s+-i|\bmv\s|\bcp\s|\brm\s/.test(cmd)) return { kind: 'changed', part: 'the main screen' };
      if (/^\s*(cd\s+\S+\s*[;&]+\s*)?(cat|ls|grep|rg|sed\s+-n|head|tail|find|wc)\b/.test(cmd)) return { kind: 'looked' };
      // Anything else (date, node -e, a sum) is Claude thinking, not trying the app: no step.
      // "Tried it out" comes only from Hatch's own run of the app (engine selfTest).
      return null;
    }
    default:
      return null;
  }
}

function changedStep(file) {
  if (/(NOTES|PREFERENCES)\.md$/.test(file)) return null;
  if (/app\.json$/.test(file)) return { kind: 'changed', part: 'the icon' };
  return { kind: 'changed', part: partFor(file) };
}

/**
 * Collapses a turn's steps into plain lines: runs of the same step merge,
 * "Changed the main screen · 3 edits". Looking around is said once per run.
 */
export function collapseSteps(steps) {
  const runs = [];
  for (const st of steps) {
    const key = st.kind === 'changed' ? `changed:${st.part}` : st.kind === 'text' ? `text:${st.text}` : st.kind;
    const last = runs[runs.length - 1];
    if (last && last.key === key) last.count++;
    else runs.push({ key, kind: st.kind, part: st.part, text: st.text, count: st.kind === 'typeProblems' ? st.count : 1 });
  }
  return runs.map((r) => {
    if (r.kind === 'looked') return S.stepLooked;
    if (r.kind === 'changed') return r.count > 1 ? S.stepChangedCount(r.part, r.count) : S.stepChanged(r.part);
    if (r.kind === 'tried') return S.stepTried;
    if (r.kind === 'fixed') return S.stepFixed;
    if (r.kind === 'polished') return S.stepPolished;
    if (r.kind === 'untested') return S.stepUntested;
    if (r.kind === 'typeProblems') return S.stepTypeProblems(r.count);
    return r.text;
  });
}

/** A plain name for the part of the app a file holds ("the main screen"); never a file name. */
export function partFor(file) {
  const base = String(file || '').split('/').pop().replace(/\.[^.]+$/, '');
  if (!base || base === 'index' || base === 'App') return 'the main screen';
  const words = base.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').toLowerCase().trim();
  if (/screen$/.test(words)) return `the ${words}`;
  if (/(theme|colou?rs?|style)/.test(words)) return 'the colours';
  return `the ${words}`;
}

/** One status line per tool step, or null for steps the person need not see. */
export function stepLine(tool) {
  const file = tool.input?.file_path || tool.input?.path || tool.input?.notebook_path || '';
  switch (tool.name) {
    case 'Read':
    case 'Glob':
    case 'Grep':
    case 'LS':
      return S.looking;
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      if (/app\.json$/.test(file)) return S.icon;
      if (/(NOTES|PREFERENCES)\.md$/.test(file)) return null;
      return S.changingPart(partFor(file));
    case 'Bash': {
      // Claude sometimes writes files through the shell; describe what it does, not that it ran a command.
      const cmd = String(tool.input?.command || '');
      const target = /(?:>|tee\s+(?:-a\s+)?)\s*["']?([\w./-]+\.(?:json|tsx|ts|jsx|js|md))\b/.exec(cmd)?.[1];
      if (target) {
        if (/app\.json$/.test(target)) return S.icon;
        if (/(NOTES|PREFERENCES)\.md$/.test(target)) return null;
        if (/theme\.json$/.test(target)) return S.changingPart('the look');
        return S.changingPart(partFor(target));
      }
      if (/\bsed\s+-i|\bmv\s|\bcp\s|\brm\s/.test(cmd)) return S.changing;
      if (/^\s*(cd\s+\S+\s*[;&]+\s*)?(cat|ls|grep|rg|sed\s+-n|head|tail|find|wc)\b/.test(cmd)) return S.looking;
      if (/\b(tsc|typecheck|bun\s+test|node\s+--test|npm\s+test)\b/.test(cmd)) return S.checking;
      // Anything else (date, node -e, a sum) says nothing: the bar keeps its line ("Thinking…").
      // "Trying your app out…" is sent only when Hatch really runs the app (engine.mjs selfTest).
      return null;
    }
    default:
      return null;
  }
}
