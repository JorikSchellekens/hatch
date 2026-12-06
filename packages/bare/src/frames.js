// The wire between Hatch and its Bare processes, both directions, over stdio:
//   a JSON object on one line ("\n"-terminated), or
//   a binary frame: the line {"bin":1,"n":<bytes>,...meta} followed by exactly n raw bytes.
// JSON lines carry calls, replies and events; binary frames carry bulk data
// (file chunks, a worker's bytes) without base64.
import b4a from 'b4a';

export const MAX_LINE = 1024 * 1024;
export const MAX_BIN = 16 * 1024 * 1024;
const NL = 10;

export function encodeJson(obj) {
  return b4a.from(JSON.stringify(obj) + '\n');
}

export function encodeBin(meta, bytes) {
  return b4a.concat([b4a.from(JSON.stringify({ ...meta, bin: 1, n: bytes.length }) + '\n'), bytes]);
}

export class Decoder {
  /** @param {(obj:object)=>void} onJson @param {(meta:object, bytes:Uint8Array)=>void} onBin */
  constructor(onJson, onBin) {
    this.onJson = onJson;
    this.onBin = onBin;
    this.buf = b4a.alloc(0);
    this.want = null; // pending binary frame header
  }

  push(chunk) {
    this.buf = this.buf.length ? b4a.concat([this.buf, chunk]) : chunk;
    for (;;) {
      if (this.want) {
        if (this.buf.length < this.want.n) return;
        const bytes = this.buf.subarray(0, this.want.n);
        this.buf = this.buf.subarray(this.want.n);
        const meta = this.want;
        this.want = null;
        this.onBin(meta, b4a.from(bytes));
        continue;
      }
      const i = this.buf.indexOf(NL);
      if (i === -1) {
        if (this.buf.length > MAX_LINE) throw new Error('frame line too long');
        return;
      }
      const line = b4a.toString(this.buf.subarray(0, i));
      this.buf = this.buf.subarray(i + 1);
      if (!line.trim()) continue;
      const obj = JSON.parse(line);
      if (obj && obj.bin === 1) {
        if (!(obj.n >= 0 && obj.n <= MAX_BIN)) throw new Error('binary frame too big');
        this.want = obj;
      } else this.onJson(obj);
    }
  }
}
