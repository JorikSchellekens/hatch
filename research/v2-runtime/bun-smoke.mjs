// hatchd-shaped smoke test for Bun on Android: ws server on 127.0.0.1, child_process
// spawn with piped stdio (as hatchd drives claude), fs, crypto.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
const t0 = Date.now();
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req, srv) { return srv.upgrade(req) ? undefined : new Response("no"); },
  websocket: { message(ws, m) { ws.send("echo:" + m); } } });
const ws = new WebSocket(`ws://127.0.0.1:${server.port}`);
const echoed = await new Promise((r) => { ws.onopen = () => ws.send("hi"); ws.onmessage = (e) => r(e.data); });
const child = spawn("claude", ["--version"], { stdio: ["pipe", "pipe", "inherit"] });
let out = ""; child.stdout.on("data", (d) => (out += d));
const code = await new Promise((r) => child.on("close", r));
console.log(JSON.stringify({ bun: Bun.version, platform: process.platform, ws: echoed, claude: out.trim(), code, uuid: crypto.randomUUID().length, ms: Date.now() - t0 }));
ws.close(); server.stop(); process.exit(0);
