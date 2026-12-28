// The wire between Hatch and its Bare processes, both directions, over stdio:
//   a JSON object on one line ("\n"-terminated), or
//   a binary frame: the line {"bin":1,"n":<bytes>,...meta} followed by exactly n raw bytes.
// JSON lines carry calls, replies and events; binary frames carry bulk data
// (file chunks, a worker's bytes) without base64. A JSON message too long for a
// line travels as binary frames with j: 1 (more follows) and j: 2 (the last part).
import b4a from 'b4a';

export const MAX_LINE = 1024 * 1024;
export const MAX_BIN = 16 * 1024 * 1024;
export const MAX_MESSAGE = 32 * 1024 * 1024;
export const PART = 512 * 1024;
const NL = 10;

const tooBig = (what) => Object.assign(new Error(`${what} is too big to send at once`), { code: 'TOO_BIG' });

export function encodeJson(obj) {
  const line = b4a.from(JSON.stringify(obj) + '\n');
  if (line.length <= PART) return line;
  const n = line.length - 1;
  if (n > MAX_MESSAGE) throw tooBig('That');
  const out = [];
  for (let i = 0; i < n; i += PART) out.push(frame({ j: i + PART < n ? 1 : 2 }, line.subarray(i, Math.min(n, i + PART))));
  return b4a.concat(out.flat());
}

export function encodeBin(meta, bytes) {
  if (bytes.length > MAX_BIN) throw tooBig('That');
  return b4a.concat(frame(meta, bytes));
}

const frame = (meta, bytes) => [b4a.from(JSON.stringify({ ...meta, bin: 1, n: bytes.length }) + '\n'), bytes];

/**
 * Takes the wire apart. What does not fit or cannot be read is skipped and told
 * to onBad; it never throws, and the frames after it still arrive.
 */
export class Decoder {
  /**
   * @param {(obj:object)=>void} onJson
   * @param {(meta:object, bytes:Uint8Array)=>void} onBin
   * @param {(why:string)=>void} [onBad]
   */
  constructor(onJson, onBin, onBad = () => {}) {
    this.onJson = onJson;
    this.onBin = onBin;
    this.onBad = onBad;
    this.buf = b4a.alloc(0);
    this.want = null; // pending binary frame header
    this.skip = 0; // bytes of a refused binary frame still to come
    this.skipLine = false; // inside a line that is too long
    this.parts = []; // a long JSON message so far; null while it is being refused
    this.size = 0;
  }

  push(chunk) {
    this.buf = this.buf.length ? b4a.concat([this.buf, chunk]) : chunk;
    for (;;) {
      if (this.skip) {
        const n = Math.min(this.skip, this.buf.length);
        this.buf = this.buf.subarray(n);
        this.skip -= n;
        if (this.skip) return;
      }
      if (this.want) {
        if (this.buf.length < this.want.n) return;
        const bytes = b4a.from(this.buf.subarray(0, this.want.n));
        this.buf = this.buf.subarray(this.want.n);
        const meta = this.want;
        this.want = null;
        if (meta.j) this._part(meta.j, bytes);
        else this.onBin(meta, bytes);
        continue;
      }
      const i = this.buf.indexOf(NL);
      if (i === -1) {
        if (this.skipLine || this.buf.length > MAX_LINE) {
          if (!this.skipLine) this.onBad('a line is too long');
          this.skipLine = true;
          this.buf = b4a.alloc(0);
        }
        return;
      }
      const raw = this.buf.subarray(0, i);
      this.buf = this.buf.subarray(i + 1);
      if (this.skipLine) {
        this.skipLine = false;
        continue;
      }
      if (raw.length > MAX_LINE) {
        this.onBad('a line is too long');
        continue;
      }
      const line = b4a.toString(raw);
      if (line.trim()) this._line(line);
    }
  }

  _line(line) {
    const obj = this._parse(line);
    if (!obj) return;
    if (obj.bin !== 1) return this.onJson(obj);
    if (Number.isSafeInteger(obj.n) && obj.n >= 0 && obj.n <= MAX_BIN) this.want = obj;
    else {
      this.onBad('a binary frame is too big');
      this.skip = Number.isSafeInteger(obj.n) && obj.n > 0 ? obj.n : 0;
    }
  }

  _part(j, bytes) {
    this.size += bytes.length;
    if (this.parts && this.size > MAX_MESSAGE) {
      this.parts = null;
      this.onBad('a message is too big');
    }
    this.parts?.push(bytes);
    if (j !== 2) return;
    const parts = this.parts;
    this.parts = [];
    this.size = 0;
    if (!parts) return;
    const obj = this._parse(b4a.toString(b4a.concat(parts)));
    if (obj) this.onJson(obj);
  }

  _parse(text) {
    let obj = null;
    try {
      obj = JSON.parse(text);
    } catch {}
    if (obj && typeof obj === 'object') return obj;
    this.onBad('a message cannot be read');
    return null;
  }
}
