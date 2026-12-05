// Test-only stand-in for the Messages API, so the spike can drive Claude Code's tool loop
// (Bash, Grep, Write) inside the app sandbox without anyone's real login.
// It is NOT a product path: hatchd strips ANTHROPIC_* from claude's env (SPEC 4.1).
// Script: turn 1 -> Bash, turn 2 -> Bash search (rg/grep), turn 3 -> Write, turn 4 -> final text.
// Every tool_result it receives is appended to $LOG (default ./mock-api.log).
import http from "node:http";
import fs from "node:fs";

const PORT = Number(process.env.PORT || 47123);
const LOG = process.env.LOG || "mock-api.log";
const log = (s) => fs.appendFileSync(LOG, s + "\n");

const steps = [
  { name: "Bash", input: { command: "echo shell=$0 bash=$BASH_VERSION; uname -m; git --version; node --version; esbuild --version", description: "probe tools" } },
  { name: "Bash", input: { command: "rg -n needle . ; echo rg=$?; grep -rn needle . ; echo grep=$?; find . -name hay.txt; echo find=$?; type -t grep find", description: "search" } },
  { name: "Write", input: { file_path: "WRITTEN.txt", content: "written by claude in the app sandbox\n" } },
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
    const isMain = JSON.stringify(body.messages || []).includes("HATCH_PROBE");
    if (!isMain) return reply(res, body, [{ type: "text", text: "ok" }], "end_turn");
    const results = toolResults(body);
    if (!results.length) log("tools: " + (body.tools || []).map((t) => t.name).join(","));
    for (const r of results.slice(-1)) log("tool_result: " + JSON.stringify(r.content).slice(0, 1500));
    const step = steps[results.length];
    if (step) return reply(res, body, [{ type: "tool_use", id: "toolu_mock_" + results.length, ...step }], "tool_use");
    return reply(res, body, [{ type: "text", text: "probe finished" }], "end_turn");
  });
}).listen(PORT, "127.0.0.1", () => log(`mock api on ${PORT}`));
