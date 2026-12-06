// Test-only stand-in for the Messages API (from research/v2-runtime/mock-api.mjs), so a
// whole hatchd turn can run on an emulator without anyone's real login. Enabled only by
// `adb shell setprop debug.hatch.mock_api http://10.0.2.2:47123` (EngineV2.claudePrefix).
// A prompt containing HATCH_PROBE gets: Bash (tools), Bash search (rg/grep/find),
// Write index.tsx (a tiny kit app, so hatchd bundles it with esbuild and commits it
// with git on /sdcard), then a final text. Every tool_result goes to $LOG.
// Every tool_result it receives is appended to $LOG (default ./mock-api.log).
import http from "node:http";
import fs from "node:fs";

const PORT = Number(process.env.PORT || 47123);
const LOG = process.env.LOG || "mock-api.log";
const SLOW_MS = Number(process.env.SLOW_MS || 0);
const log = (s) => fs.appendFileSync(LOG, s + "\n");

const steps = [
  { name: "Bash", input: { command: "echo shell=$0 bash=$BASH_VERSION; pwd; uname -m; git --version; esbuild --version; bun --version; echo needle > hay.txt", description: "probe tools" } },
  { name: "Bash", input: { command: "rg -n needle . ; echo rg=$?; grep -rn needle . ; echo grep=$?; find . -name hay.txt; echo find=$?; rm -f hay.txt", description: "search" } },
  { name: "Write", input: { file_path: "index.tsx", content: "import React from 'react';\nimport { Screen, Text } from '@hatch/kit';\n\nexport default function App() {\n  return (\n    <Screen>\n      <Text variant=\"headline\">Made by the v2 engine</Text>\n    </Screen>\n  );\n}\n" } },
];

function toolResults(body) {
  const out = [];
  for (const m of body.messages || []) {
    if (!Array.isArray(m.content)) continue;
    for (const c of m.content) if (c.type === "tool_result") out.push(c);
  }
  return out;
}

function sse(res, events) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const [type, data] of events) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.end();
}

function reply(res, body, content, stop) {
  const msg = { id: "msg_mock_" + Date.now(), type: "message", role: "assistant", model: body.model,
    content: [], stop_reason: null, stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } };
  if (!body.stream) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ...msg, content, stop_reason: stop }));
  }
  const ev = [["message_start", { message: msg }]];
  content.forEach((c, i) => {
    if (c.type === "text") {
      ev.push(["content_block_start", { index: i, content_block: { type: "text", text: "" } }]);
      ev.push(["content_block_delta", { index: i, delta: { type: "text_delta", text: c.text } }]);
    } else {
      ev.push(["content_block_start", { index: i, content_block: { type: "tool_use", id: c.id, name: c.name, input: {} } }]);
      ev.push(["content_block_delta", { index: i, delta: { type: "input_json_delta", partial_json: JSON.stringify(c.input) } }]);
    }
    ev.push(["content_block_stop", { index: i }]);
  });
  ev.push(["message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }]);
  ev.push(["message_stop", {}]);
  sse(res, ev);
}

function automationAnswer(res, body, all) {
  const tools = (body.tools || []).map((t) => t.name);
  if (toolResults(body).length) return reply(res, body, [{ type: "text", text: "ok" }], "end_turn");
  log(`automation request: keys ${Object.keys(body).join(",")} tools ${tools.join(",")}`);
  const now = /Now: (\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(all);
  const t = now ? new Date(Date.UTC(+now[1], +now[2] - 1, +now[3], +now[4], +now[5])) : new Date();
  t.setUTCMinutes(t.getUTCMinutes() + Number(process.env.AUTO_IN_MIN || 2));
  const at = `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`;
  const act = /\\n- ([a-z0-9._-]+)\/([A-Za-z0-9_]+):/.exec(all);
  const steps = act ? [{ type: "action", appId: act[1], action: act[2] }, { type: "notify", body: "{result}" }] : [{ type: "notify", body: "Hello from an automation" }];
  const answer = { op: "create", automation: { name: "Test nudge", trigger: { type: "time", at }, steps } };
  log(`automation answer: ${JSON.stringify(answer)}`);
  const tool = tools.find((n) => /structured|output/i.test(n));
  if (tool) return reply(res, body, [{ type: "tool_use", id: "toolu_mock_s", name: tool, input: answer }], "tool_use");
  return reply(res, body, [{ type: "text", text: JSON.stringify(answer) }], "end_turn");
}

http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    log(`${req.method} ${req.url}`);
    if (!req.url.startsWith("/v1/messages") || req.url.includes("count_tokens")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ input_tokens: 10 }));
    }
    let body = {};
    try { body = JSON.parse(raw); } catch {}
    const all = JSON.stringify(body.messages || []);
    // Automations (SPEC 6.9): hatchd's Haiku call. Answers "create" with a time trigger
    // AUTO_IN_MIN (default 2) minutes after the phone's "Now:", running the first listed
    // action (if any) and then notifying with its answer.
    if (all.includes("You manage Hatch automations")) return automationAnswer(res, body, all);
    const isMain = all.includes("HATCH_PROBE");
    if (!isMain) return reply(res, body, [{ type: "text", text: "ok" }], "end_turn");
    const results = toolResults(body);
    if (!results.length) log("tools: " + (body.tools || []).map((t) => t.name).join(","));
    for (const r of results.slice(-1)) log("tool_result: " + JSON.stringify(r.content).slice(0, 1500));
    let step = steps[results.length];
    // The Write tool wants an absolute path, as the real CLI writes: take the working
    // directory from the prompt's environment block (Claude Code 2.1.337 says
    // " - Primary working directory: <path>"), else from the first probe's `pwd` line.
    const cwd =
      /working directory: ([^\s"\\]+)/i.exec(JSON.stringify(body.system || "") + JSON.stringify(body.messages || []))?.[1] ||
      /\\n(\/[^\s"\\]+)\\n/.exec(JSON.stringify(results[0]?.content ?? ""))?.[1];
    if (step && step.name === "Write" && cwd) step = { ...step, input: { ...step.input, file_path: `${cwd}/${step.input.file_path}` } };
    if (step && step.name === "Write") log("cwd: " + cwd);
    // SLOW_MS: hold the first answer that long, for a turn that is still running
    // while a test does something else (closing Hatch in Recents, for example).
    if (step && results.length === 0 && SLOW_MS > 0) {
      log(`slow: holding the first answer ${SLOW_MS} ms`);
      return setTimeout(() => reply(res, body, [{ type: "tool_use", id: "toolu_mock_0", ...step }], "tool_use"), SLOW_MS);
    }
    if (step) return reply(res, body, [{ type: "tool_use", id: "toolu_mock_" + results.length, ...step }], "tool_use");
    return reply(res, body, [{ type: "text", text: "probe finished" }], "end_turn");
  });
}).listen(PORT, "127.0.0.1", () => log(`mock api on ${PORT}`));
