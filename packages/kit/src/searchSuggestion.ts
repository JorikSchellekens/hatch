// The row under home search results (SPEC 3.2, COPY drawer.make / drawer.ask).
// It lives in the kit, which the host injects at runtime, because the home app on a
// phone is the owner's own copy from first install and never updates from the APK:
// anything decided only in apps-default/home would not reach existing phones.
import React from 'react';

/** A question or an automation is asked, not made: "what automations do I have", "remind me at 9". */
const ASK_RE =
  /\?\s*$|^(what|which|who|how|when|why|do|does|did|is|are|can|have)\b|\b(automations?|reminders?|nudges?|remind me|nudge me|notify me|ping me|every ?(day|morning|evening|night|week|weekday|hour)|whenever)\b/i;

export type SearchSuggestion = { kind: 'ask' | 'make'; label: string };

export function searchSuggestion(query: string): SearchSuggestion {
  const q = query.trim();
  return ASK_RE.test(q) ? { kind: 'ask', label: `Ask: ${q}` } : { kind: 'make', label: `Make: ${q}` }; // drawer.ask / drawer.make
}

/**
 * Homes copied before the Ask row draw their own "Make: <query>" text. The Drawer passes
 * its footer through this so those homes show "Ask: <query>" for questions too (their tap
 * calls hatch.launcher.make, which the host also routes as a question). Only that exact
 * string is replaced; any other footer is returned as it is.
 */
export function relabelLegacyMake(node: React.ReactNode, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return node;
  const s = searchSuggestion(q);
  if (s.kind !== 'ask') return node;
  const legacy = `Make: ${q}`;
  const walk = (n: React.ReactNode): React.ReactNode => {
    if (n === legacy) return s.label;
    if (Array.isArray(n)) {
      let changed = false;
      const out = n.map((c) => {
        const r = walk(c);
        if (r !== c) changed = true;
        return r;
      });
      return changed ? out : n;
    }
    if (React.isValidElement(n)) {
      const props = n.props as { children?: React.ReactNode };
      if (props.children === undefined) return n;
      const kids = walk(props.children);
      return kids === props.children ? n : React.cloneElement(n, undefined, kids);
    }
    return n;
  };
  return walk(node);
}
