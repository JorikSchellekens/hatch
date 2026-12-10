// The MCP tools Claude uses to edit an app copy (apkCopy.mjs starts this file as
// its own small process for each edit). Node built-ins only, so the child does
// not load hatchd: build-v2 does not bundle it, withHatchEngine copies it next to
// hatchd.js.
//
// An edit is an overlay: the decoded project (the tree) is read-only here, and
// every file Claude writes goes to <job>/overlay. ApkCopies.kt applies the
// overlay to the tree when it builds the copy, so an edit never copies the
// whole project. Hatch's own "Ask Hatch" tab (dev/hatch/copyhook) can't be
// changed: Hatch puts it back at every build.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const JOB_ID = /^[0-9a-f]{32}$/;
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const TEXT = /\.(xml|smali|json|txt|js|css|html?|svg|properties|lua)$/i;
const MAX_FILE = 2 * 1024 * 1024;
const textDecoder = new TextDecoder('utf-8', { fatal: true });

const unavailable = () => new Error('This app edit is unavailable.');

/** The job folder and the project tree it edits, from the env hatchd runs with (EngineV2.kt). */
export function jobDirs(id, env = process.env) {
  const work = env.HATCH_APK_COPY_WORK;
  const projects = env.HATCH_APK_COPY_PROJECTS;
  if (!work || !projects || typeof id !== 'string' || !JOB_ID.test(id)) throw unavailable();
  const job = path.join(fs.realpathSync(work), id);
  if (fs.realpathSync(job) !== job) throw unavailable();
  const original = fs.readFileSync(path.join(job, 'original'), 'utf8');
  if (!PACKAGE.test(original)) throw unavailable();
  const tree = path.join(fs.realpathSync(projects), original, 'tree');
  if (fs.realpathSync(tree) !== tree) throw unavailable();
  return { job, tree };
}

const string = { type: 'string' };
const integer = { type: 'integer' };
const tool = (name, description, properties, required) => ({
  name, description, inputSchema: { type: 'object', properties, required },
});
export const tools = [
  tool('list', 'List a project folder, with paths relative to the project root.', { path: string, offset: integer }, []),
  tool('search', 'Find literal text in project files inside a folder.', { path: string, query: string }, ['query']),
  tool('read', 'Read up to 200 lines of a text file, starting at a 1-based line number.', { path: string, line: integer }, ['path']),
  tool('replace', 'Replace one unique exact text fragment in an existing file.', { path: string, old: string, text: string }, ['path', 'old', 'text']),
  tool('create', 'Create a new text file in the project, including its parent folders.', { path: string, text: string }, ['path', 'text']),
];

/** True for Hatch's own hook files, which Claude may read but never change. */
export function isHookPath(rel) {
  return /(^|\/)dev\/hatch\/copyhook(\/|$)/i.test(rel);
}

export function projectTools(job, tree) {
  const overlay = path.join(job, 'overlay');
  if (fs.realpathSync(tree) !== tree) throw unavailable();
  function parts(rel = '') {
    if (typeof rel !== 'string' || (rel && rel.split('/').some((part) => !part || part.startsWith('.') || part.includes('\\')))) {
      throw new Error('Use a path relative to this app project.');
    }
    return rel ? rel.split('/') : [];
  }
  /** One path under a root, refusing symbolic links on the way. */
  function under(root, list) {
    let file = root;
    for (const part of list) {
      file = path.join(file, part);
      if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Symbolic links are unavailable.');
    }
    return file;
  }
  /** The file Claude sees: its own edit if there is one, else the project's. */
  function effective(list) {
    const mine = under(overlay, list);
    if (fs.existsSync(mine)) return mine;
    return under(tree, list);
  }
  function read(file) {
    const stat = fs.statSync(file);
    if (!TEXT.test(file) || !stat.isFile() || stat.size > MAX_FILE) throw new Error('This file is unavailable as editable text.');
    return textDecoder.decode(fs.readFileSync(file));
  }
  /** Names in a folder of the edited project: the tree's and the overlay's together. */
  function entries(list) {
    const seen = new Map();
    for (const root of [tree, overlay]) {
      const dir = under(root, list);
      if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.') || !(e.isFile() || e.isDirectory())) continue;
        seen.set(e.name, e.isDirectory());
      }
    }
    if (!seen.size && !fs.statSync(effective(list), { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error('Could not open that project path.');
    }
    return seen;
  }
  function search(start, query) {
    if (typeof query !== 'string' || !query || query.length > 300 || query.includes('\n')) throw new Error('Use a short, single-line search.');
    const stack = [start];
    const hits = [];
    while (stack.length && hits.length < 40) {
      const list = stack.pop();
      for (const [name, isDir] of entries(list)) {
        const next = [...list, name];
        if (isDir) { stack.push(next); continue; }
        const rel = next.join('/');
        if (!TEXT.test(rel)) continue;
        let contents;
        try { contents = read(effective(next)); } catch { continue; }
        const lines = contents.split(/\r?\n/);
        const index = lines.findIndex((line) => line.includes(query));
        if (index >= 0) hits.push(`${rel}:${index + 1}: ${lines[index].trim().slice(0, 240)}`);
        if (hits.length >= 40) break;
      }
    }
    return hits.join('\n') || 'No matches.';
  }
  return (name, args = {}) => {
    const list = parts(args.path);
    const rel = list.join('/');
    if (name === 'list') {
      const names = [...entries(list)].map(([n, isDir]) => n + (isDir ? '/' : '')).sort();
      const offset = Number.isInteger(args.offset) ? Math.max(0, args.offset) : 0;
      return JSON.stringify({ entries: names.slice(offset, offset + 150), total: names.length });
    }
    if (name === 'search') return search(list, args.query);
    if (name === 'read') {
      const lines = read(effective(list)).split(/\r?\n/);
      const start = Number.isInteger(args.line) ? Math.max(0, args.line - 1) : 0;
      const result = [];
      let size = 0;
      for (let i = start; i < Math.min(lines.length, start + 200); i++) {
        const line = lines[i].slice(0, 2000);
        if (size + line.length > 16000) break;
        size += line.length;
        result.push(`${i + 1}: ${line}`);
      }
      return `${lines.length} lines total\n${result.join('\n')}`;
    }
    if (name !== 'replace' && name !== 'create') throw new Error('Unknown tool.');
    if (isHookPath(rel)) throw new Error('This is Hatch’s Ask Hatch tab. It can’t be changed.');
    if (!list.length || !TEXT.test(rel) || typeof args.text !== 'string') throw new Error('Choose an editable text file.');
    let text = args.text;
    if (name === 'replace') {
      const current = read(effective(list));
      if (typeof args.old !== 'string' || !args.old || current.indexOf(args.old) < 0 ||
          current.indexOf(args.old) !== current.lastIndexOf(args.old)) {
        throw new Error('The old text must occur exactly once. Read the file and try again.');
      }
      text = current.replace(args.old, () => args.text);
      if (text === current) return 'No change.';
    } else if (fs.existsSync(effective(list))) {
      throw new Error('That file already exists. Use replace to change it.');
    }
    if (Buffer.byteLength(text) > MAX_FILE) throw new Error('The edited file is too large.');
    const file = under(overlay, list);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    fs.writeFileSync(path.join(job, 'changed'), '');
    return 'Saved.';
  };
}

export async function serveApkCopyTools(id) {
  const { job, tree } = jobDirs(id);
  const call = projectTools(job, tree);
  const input = readline.createInterface({ input: process.stdin });
  for await (const line of input) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (m.id == null) continue;
    let result;
    switch (m.method) {
      case 'initialize':
        result = {
          protocolVersion: m.params?.protocolVersion ?? '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'hatch-apk-copy', version: '1.0.0' },
        };
        break;
      case 'ping': result = {}; break;
      case 'tools/list': result = { tools }; break;
      case 'tools/call':
        try {
          result = { content: [{ type: 'text', text: call(m.params?.name, m.params?.arguments) }] };
        } catch (error) {
          result = { isError: true, content: [{ type: 'text', text: error.code ? 'Could not open that project path.' : error.message }] };
        }
        break;
      default:
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } }) + '\n');
        continue;
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\n');
  }
}

// `bun apkCopyTools.mjs <job id>`: the MCP server for one edit.
// The file-name check keeps a bundle that inlines this module from serving.
if (process.argv[1] && path.basename(process.argv[1]) === 'apkCopyTools.mjs' &&
    fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await serveApkCopyTools(process.argv[2]);
  process.exit(0);
}
