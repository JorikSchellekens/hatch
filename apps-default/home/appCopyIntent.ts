export type CopyTarget = { pkg: string; name: string; user?: number; prompt?: string };

type AndroidApp = {
  package: string;
  label: string;
  user: number;
  work: boolean;
  system: boolean;
  hatch: boolean;
  /** An app copy: the original it stands in for. Edits go to the original's project. */
  copyOf?: string;
};

export function canEditCopy(app: AndroidApp) {
  if (app.copyOf) return !app.work;
  return !app.work && !app.system && !app.hatch && !app.package.startsWith('dev.hatch.copy.');
}

/** The package an edit of this row works on: the original, also when its copy is listed. */
export function editTarget(app: AndroidApp): CopyTarget {
  return { pkg: app.copyOf ?? app.package, name: app.label, user: app.user };
}

/** Resolves only explicit edits of a clearly named Android app. */
export function appCopyIntent(input: string, apps: readonly AndroidApp[], miniNames: readonly string[]): CopyTarget | null {
  const text = input.trim().replace(/^(?:hey[ ,]+)?hatch(?:[ ,:]+|$)/i, '').replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const normalize = (name: string) => name.trim().replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').toLocaleLowerCase();
  function target(name: string, prompt: string): CopyTarget | null {
    const wanted = normalize(name);
    if (!wanted || miniNames.some((name) => normalize(name) === wanted)) return null;
    const hits = new Map(apps.filter((app) => canEditCopy(app) &&
      (normalize(app.label) === wanted || app.package === wanted || app.copyOf === wanted)).map((app) => [app.copyOf ?? app.package, app]));
    if (hits.size !== 1) return null;
    const app = hits.values().next().value;
    if (!app) return null;
    return { ...editTarget(app), prompt };
  }

  const edit = /^(?:edit|change|customi[sz]e)\s+(?:a copy of\s+)?(.+)$/i.exec(text);
  if (edit) {
    const rest = edit[1];
    const whole = target(rest, '');
    if (whole) return whole;
    for (const m of rest.matchAll(/(?:\s+(?:to|and)\s+|,\s+)/gi)) {
      const hit = target(rest.slice(0, m.index), rest.slice(m.index + m[0].length));
      if (hit) return hit;
    }
  }
  if (/^add\s+/i.test(text)) {
    for (const m of text.matchAll(/\s+to (?:a copy of|the Android app)\s+/gi)) {
      const hit = target(text.slice(m.index + m[0].length), text.slice(0, m.index));
      if (hit?.prompt) return hit;
    }
  }
  return null;
}
