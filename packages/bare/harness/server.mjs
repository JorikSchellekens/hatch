// The mailbox in its own network, for the scenarios.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { DHT_HOSTS, SERVER_HOST } from './world.mjs';

export function startServer() {
  fs.mkdirSync('/tmp/mailbox', { recursive: true });
  const child = spawn('ip', ['netns', 'exec', 'server', 'node', '/repo/packages/mailbox/src/main.js'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, MAILBOX_DIR: '/tmp/mailbox', MAILBOX_PORT: '49737', MAILBOX_BOOTSTRAP: `${DHT_HOSTS[0]}:49737` },
  });
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      const key = /mailbox ([0-9a-f]{64})/.exec(String(d));
      if (key) resolve(key[1]);
    });
    child.on('exit', (code) => reject(new Error(`the mailbox ended: ${code}`)));
  });
}
