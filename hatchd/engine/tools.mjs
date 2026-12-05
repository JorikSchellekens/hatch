// Helpers the v2 engine runs with the bundled Bun (modules/hatch-engine, EngineV2.kt).
//   bun tools.mjs unzstd <in.zst> <out> <sha256>
//     Streams the zstd file into <out>.part, checks the sha256 of the result,
//     then renames it to <out>. Prints one JSON line: {ok, bytes, sha256, ms} or {ok:false, error}.
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

const [cmd, ...args] = process.argv.slice(2);

async function unzstd(input, out, want) {
  const t0 = Date.now();
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  const tap = new Transform({
    transform(chunk, _enc, cb) {
      hash.update(chunk);
      bytes += chunk.length;
      cb(null, chunk);
    },
  });
  const part = out + '.part';
  await pipeline(fs.createReadStream(input), zlib.createZstdDecompress(), tap, fs.createWriteStream(part, { mode: 0o700 }));
  const sha256 = hash.digest('hex');
  if (want && sha256 !== want.toLowerCase()) {
    fs.rmSync(part, { force: true });
    return { ok: false, error: 'checksum', sha256, bytes };
  }
  fs.renameSync(part, out);
  return { ok: true, bytes, sha256, ms: Date.now() - t0 };
}

try {
  if (cmd === 'unzstd') {
    const r = await unzstd(args[0], args[1], args[2]);
    console.log(JSON.stringify(r));
    process.exit(r.ok ? 0 : 3);
  }
  console.log(JSON.stringify({ ok: false, error: `unknown command ${cmd}` }));
  process.exit(2);
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: String(e?.message || e) }));
  process.exit(1);
}
