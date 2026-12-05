// TEST ONLY: sends one turn to a running hatchd and prints what comes back.
//   node turn.mjs <token> [port] [prompt]
// On an emulator: adb forward tcp:7457 tcp:7457, and the token is the
// debug.hatch.test_token property (only honoured while debug.hatch.mock_api is set).
const [token, port = '7457', prompt = 'HATCH_PROBE make me a probe app'] = process.argv.slice(2);
const t0 = Date.now();
const ws = new WebSocket(`ws://127.0.0.1:${port}`);
const ms = () => `${String(Date.now() - t0).padStart(6)} ms`;
ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token }));
ws.onclose = (e) => {
  console.log(ms(), 'closed', e.code, e.reason);
  process.exit(e.code === 4001 ? 2 : 0);
};
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  console.log(ms(), JSON.stringify(m).slice(0, 400));
  if (m.type === 'hello') ws.send(JSON.stringify({ type: 'prompt', appId: null, text: prompt, requestId: 'v2test' }));
  if ((m.type === 'done' || m.type === 'error' || m.type === 'needs') && m.requestId === 'v2test') {
    ws.send(JSON.stringify({ type: 'history', appId: m.appId }));
    setTimeout(() => process.exit(m.type === 'done' && m.commit ? 0 : 1), 1500);
  }
};
setTimeout(() => {
  console.log(ms(), 'timeout');
  process.exit(3);
}, 240000);
