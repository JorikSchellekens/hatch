// Claude's one way to run Hatch's checks during a turn (design/BLANK_SLATE.md,
// disagreement 1): Claude has no shell, so instead of `tsc` or a bundle command
// it calls the MCP tool `mcp__hatch__check`. The claude CLI starts hatchd itself
// as a stdio MCP server for one app folder (claude.mjs turnPolicy):
//   hatchd --check-mcp <appDir>
// (hatchd is one bundled file on the phone, so this cannot be a file of its own).
// The tool takes no input: it always checks that folder, and it writes
// nothing (the bundle is a dry run), so a fooled Claude cannot point it at
// anything else or use it to make a change go live. hatchd still runs every
// check itself after the turn; this only lets Claude find problems sooner.
import path from 'node:path';
import readline from 'node:readline';
import { config } from './config.mjs';

export const CHECK_TOOL = {
  name: 'check',
  description:
    "Runs Hatch's checks on this app without making it live: builds it (bundle and smoke check), " +
    'type-checks it against the kit, and checks the UI-thread rule. Returns every problem found, or "All checks passed." ' +
    'Use it after a change instead of any shell command. Hatch runs the same checks again after your turn.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};

const NOT_RUN = '\n\nThe smoke check did not run (its interpreter did not start on this phone), so nothing has tried to load the code.';

/** Runs the checks on appDir; resolves one plain-text report. */
export async function runChecks(dir) {
  const { bundleApp } = await import('../bundler/bundle.mjs');
  const { readInside } = await import('../bundler/inside.mjs');
  const { smokeCheck } = await import('./smoke.mjs');
  const { readDeclared } = await import('./actions.mjs');
  const { expiryProblem } = await import('./expiry.mjs');
  const { staticChecks } = await import('./checks.mjs');
  const problems = [];
  let skipped = '';
  let manifest = null;
  try {
    manifest = JSON.parse(readInside(dir, path.join(dir, 'app.json')));
  } catch (e) {
    problems.push(`app.json cannot be read: ${e.message}`);
  }
  const bundle = manifest
    ? (async () => {
        const { actions: decl, errors: actionErrors } = readDeclared(manifest);
        const errors = [...actionErrors, ...(expiryProblem(manifest) ? [expiryProblem(manifest)] : [])];
        const declared = decl.length || errors.length ? { ids: decl.map((a) => a.id), errors } : null;
        try {
          const verify = async (code) => {
            const r = await smokeCheck(code, declared);
            if (r.skipped) skipped = NOT_RUN;
            return r;
          };
          await bundleApp(dir, { verify, dryRun: true });
        } catch (e) {
          problems.push(`The app could not be built:\n${String(e?.message || e).slice(0, 4000)}`);
        }
      })()
    : Promise.resolve();
  const [stat] = await Promise.all([staticChecks(dir, { entry: config.entry }), bundle]);
  if (stat.error) problems.push(`The type check could not run: ${stat.error}`);
  for (const k of ['typecheck', 'worklets']) if (stat[k] && stat[k].ok === false) problems.push(stat[k].text);
  return (problems.length ? problems.join('\n\n') : skipped ? 'The other checks passed.' : 'All checks passed.') + skipped;
}

/** The MCP stdio server for one app folder: newline-delimited JSON-RPC 2.0. Never resolves. */
export function serveCheckTool(dir) {
  const appDir = path.resolve(dir || '.');
  // The CLI starts this in the app's folder, and tools look for their settings where
  // they run: Babel would load a browserslist config, a module, that package.json names.
  process.chdir(path.dirname(path.resolve(config.entry)));
  const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.id === undefined) return; // notifications
    if (m.method === 'initialize') {
      return send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'hatch', version: '1' } } });
    }
    if (m.method === 'tools/list') return send({ id: m.id, result: { tools: [CHECK_TOOL] } });
    if (m.method === 'tools/call') {
      if (m.params?.name !== CHECK_TOOL.name) return send({ id: m.id, result: { content: [{ type: 'text', text: 'No such tool.' }], isError: true } });
      try {
        const text = await runChecks(appDir);
        return send({ id: m.id, result: { content: [{ type: 'text', text }], isError: !/^(All|The other) checks passed\./.test(text) } });
      } catch (e) {
        return send({ id: m.id, result: { content: [{ type: 'text', text: `The checks could not run: ${e?.message || e}` }], isError: true } });
      }
    }
    if (m.method === 'ping') return send({ id: m.id, result: {} });
    send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
  });
  rl.on('close', () => process.exit(0));
  return new Promise(() => {});
}
